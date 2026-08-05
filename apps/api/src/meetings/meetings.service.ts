import { ConflictException, ForbiddenException, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { AttendeeType, AvailabilityStatus, MeetingKind, MeetingStatus, Prisma, Role } from '@prisma/client';
import { GraphError } from '../graph/graph-error';
import { GraphEventPayload } from '../graph/graph.types';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsQueueService } from '../workers/notifications-queue.service';
import { AvailabilityService } from './availability.service';
import { AvailableSlotsDto, CreateMeetingDto, ParticipantDto, UpdateMeetingDto } from './meeting.dto';
import { SchedulingPolicy } from './scheduling-policy';

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly graph: GraphService,
    private readonly availability: AvailabilityService,
    private readonly notifications: NotificationsQueueService,
  ) {}

  async create(actorId: string, dto: CreateMeetingDto) {
    const existing = await this.prisma.meeting.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
    if (existing) {
      if (existing.organizerId !== actorId) throw new ConflictException('This idempotency key was already used');
      return this.details(existing.id);
    }
    if (dto.recurrence && dto.kind !== MeetingKind.TEAM) throw new BadRequestException('Recurrence is currently supported for Team Meetings only');
    const organizer = await this.prisma.user.findUnique({ where: { id: actorId } });
    if (!organizer) throw new NotFoundException('Organizer not found');
    const range = SchedulingPolicy.buildRange(dto);
    const participants = await this.resolveParticipants(organizer.email, dto.participants);
    const availability = await this.availability.check(actorId, [organizer.email, ...participants.map((p) => p.email)], range.startsAt, range.endsAt);
    const conflicts = availability.filter((check) => check.status !== AvailabilityStatus.AVAILABLE);
    if (conflicts.length) {
      const suggestions = await this.availability.suggestedSlots(actorId, [organizer.email, ...participants.map((p) => p.email)], range.startsAt, range.durationMinutes, range.timeZone);
      throw new ConflictException({ message: 'One or more participants are not available', conflicts, suggestedSlots: suggestions });
    }

    const meeting = await this.prisma.meeting.create({
      data: {
        organizerId: actorId,
        projectId: dto.projectId,
        kind: dto.kind,
        status: MeetingStatus.SCHEDULING,
        title: dto.title,
        agenda: dto.agenda,
        objective: dto.objective,
        problemToDiscuss: dto.problemToDiscuss,
        description: dto.description,
        notes: dto.notes,
        startsAt: range.startsAt,
        endsAt: range.endsAt,
        timeZone: range.timeZone,
        recurrence: dto.recurrence as Prisma.InputJsonValue | undefined,
        idempotencyKey: dto.idempotencyKey,
        participants: { create: participants.map((participant) => ({ ...participant, availability: AvailabilityStatus.AVAILABLE })) },
        attachments: dto.attachments?.length ? { create: dto.attachments } : undefined,
      },
      include: { participants: true, attachments: true, project: true, organizer: true },
    });
    await this.recordHistory(meeting.id, actorId, 'CREATED', undefined, this.snapshot(meeting));

    try {
      const graphEvent = await this.graph.createCalendarMeeting(actorId, this.toGraphPayload(meeting));
      await this.prisma.meeting.update({
        where: { id: meeting.id },
        data: {
          status: MeetingStatus.SCHEDULED,
          graphEventId: graphEvent.id,
          graphICalUId: graphEvent.iCalUId,
          onlineMeetingId: graphEvent.onlineMeeting?.id,
          teamsJoinUrl: graphEvent.onlineMeeting?.joinUrl,
        },
      });
      await this.notifications.scheduleReminders(meeting.id, range.startsAt);
      await this.audit(actorId, 'MEETING.CREATED', meeting.id, { kind: dto.kind, graphEventId: graphEvent.id });
      return this.details(meeting.id);
    } catch (error) {
      await this.prisma.meeting.update({ where: { id: meeting.id }, data: { status: MeetingStatus.FAILED } });
      await this.recordHistory(meeting.id, actorId, 'GRAPH_CREATE_FAILED', this.snapshot(meeting), { error: this.errorMessage(error) });
      throw error;
    }
  }

  async update(actorId: string, actorRole: Role, id: string, dto: UpdateMeetingDto) {
    const meeting = await this.getOwnedOrAdmin(actorId, actorRole, id);
    if (meeting.status === MeetingStatus.CANCELLED) throw new ConflictException('Cancelled meetings cannot be edited');
    if (meeting.version !== dto.expectedVersion) throw new ConflictException('This meeting was changed by someone else. Refresh and try again.');
    if (dto.kind && dto.kind !== meeting.kind) throw new BadRequestException('A meeting type cannot be changed after creation');
    if (dto.recurrence && meeting.kind !== MeetingKind.TEAM) throw new BadRequestException('Recurrence is supported for Team Meetings only');
    if (meeting.kind === MeetingKind.TEAM && dto.startsAt && !dto.endsAt) throw new BadRequestException('Changing a Team Meeting start time also requires a new end time');
    const duration = Math.round((meeting.endsAt.getTime() - meeting.startsAt.getTime()) / 60_000);
    const range = SchedulingPolicy.buildRange({
      kind: meeting.kind,
      startsAt: dto.startsAt || meeting.startsAt.toISOString(),
      endsAt: meeting.kind === MeetingKind.TEAM ? (dto.endsAt || meeting.endsAt.toISOString()) : undefined,
      durationMinutes: meeting.kind === MeetingKind.INDIVIDUAL ? (dto.durationMinutes || duration) : undefined,
      timeZone: dto.timeZone || meeting.timeZone,
    });
    const organizer = meeting.organizer;
    const participants = dto.participants ? await this.resolveParticipants(organizer.email, dto.participants) : meeting.participants.map((p) => ({
      userId: p.userId || undefined,
      email: p.email,
      displayName: p.displayName || undefined,
      attendeeType: p.attendeeType,
    }));
    const availability = await this.availability.check(actorId, [organizer.email, ...participants.map((p) => p.email)], range.startsAt, range.endsAt);
    const conflicts = availability.filter((check) => check.status !== AvailabilityStatus.AVAILABLE);
    if (conflicts.length) {
      const suggestions = await this.availability.suggestedSlots(actorId, [organizer.email, ...participants.map((p) => p.email)], range.startsAt, range.durationMinutes, range.timeZone);
      throw new ConflictException({ message: 'One or more participants are not available', conflicts, suggestedSlots: suggestions });
    }
    const candidate = { ...meeting, ...dto, ...range, participants, recurrence: dto.recurrence || meeting.recurrence };
    if (!meeting.graphEventId) throw new ConflictException('The Microsoft event was not created; retry the meeting instead');
    const graphEvent = await this.graph.updateCalendarMeeting(actorId, meeting.graphEventId, this.toGraphPayload(candidate));
    const after = await this.prisma.meeting.update({
      where: { id },
      data: {
        title: dto.title,
        agenda: dto.agenda,
        objective: dto.objective,
        problemToDiscuss: dto.problemToDiscuss,
        description: dto.description,
        notes: dto.notes,
        projectId: dto.projectId,
        startsAt: range.startsAt,
        endsAt: range.endsAt,
        timeZone: range.timeZone,
        recurrence: (dto.recurrence || meeting.recurrence || undefined) as Prisma.InputJsonValue | undefined,
        graphICalUId: graphEvent.iCalUId || meeting.graphICalUId,
        onlineMeetingId: graphEvent.onlineMeeting?.id || meeting.onlineMeetingId,
        teamsJoinUrl: graphEvent.onlineMeeting?.joinUrl || meeting.teamsJoinUrl,
        version: { increment: 1 },
        ...(dto.participants ? {
          participants: {
            deleteMany: {},
            create: participants.map((participant) => ({ ...participant, availability: AvailabilityStatus.AVAILABLE })),
          },
        } : {}),
      },
      include: { participants: true, attachments: true, project: true, organizer: true },
    });
    await this.recordHistory(id, actorId, 'UPDATED', this.snapshot(meeting), this.snapshot(after));
    await this.notifications.scheduleReminders(id, range.startsAt);
    await this.audit(actorId, 'MEETING.UPDATED', id, { graphEventId: meeting.graphEventId });
    return this.details(id);
  }

  async cancel(actorId: string, actorRole: Role, id: string, expectedVersion: number, reason?: string) {
    const meeting = await this.getOwnedOrAdmin(actorId, actorRole, id);
    if (meeting.version !== expectedVersion) throw new ConflictException('This meeting was changed by someone else. Refresh and try again.');
    if (meeting.status === MeetingStatus.CANCELLED) return this.details(id);
    if (meeting.graphEventId) {
      try {
        await this.graph.deleteCalendarMeeting(actorId, meeting.graphEventId);
      } catch (error) {
        if (!(error instanceof GraphError) || error.status !== 404) throw error;
      }
    }
    await this.prisma.meeting.update({ where: { id }, data: { status: MeetingStatus.CANCELLED, cancelledAt: new Date(), cancellationReason: reason, version: { increment: 1 } } });
    await this.recordHistory(id, actorId, 'CANCELLED', this.snapshot(meeting), { cancellationReason: reason || null });
    await this.audit(actorId, 'MEETING.CANCELLED', id, { reason });
    return this.details(id);
  }

  async details(id: string) {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id },
      include: { organizer: true, project: true, participants: { orderBy: { attendeeType: 'asc' } }, attachments: true, history: { orderBy: { createdAt: 'desc' }, take: 50 } },
    });
    if (!meeting) throw new NotFoundException('Meeting not found');
    return meeting;
  }

  async myMeetings(actorId: string, options: { from?: string; to?: string; search?: string; kind?: MeetingKind; status?: MeetingStatus }) {
    const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: actorId } });
    const from = options.from ? new Date(options.from) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const to = options.to ? new Date(options.to) : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
    return this.prisma.meeting.findMany({
      where: {
        startsAt: { lt: to },
        endsAt: { gt: from },
        ...(options.kind ? { kind: options.kind } : {}),
        ...(options.status ? { status: options.status } : {}),
        ...(options.search ? { OR: [{ title: { contains: options.search, mode: 'insensitive' } }, { agenda: { contains: options.search, mode: 'insensitive' } }, { project: { name: { contains: options.search, mode: 'insensitive' } } }, { participants: { some: { email: { contains: options.search, mode: 'insensitive' } } } }] } : {}),
        AND: [{ OR: [{ organizerId: actorId }, { participants: { some: { email: { equals: actor.email, mode: 'insensitive' } } } }] }],
      },
      include: { organizer: { select: { displayName: true, email: true } }, project: true, participants: true },
      orderBy: { startsAt: 'asc' },
    });
  }

  individualSlots(actorId: string, dto: AvailableSlotsDto) {
    return this.prisma.user.findUniqueOrThrow({ where: { id: actorId } }).then((organizer) => this.availability.individualSlots(actorId, organizer.email, dto));
  }

  private async getOwnedOrAdmin(actorId: string, role: Role, id: string) {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id },
      include: { organizer: true, participants: true, attachments: true, project: true },
    });
    if (!meeting) throw new NotFoundException('Meeting not found');
    if (role !== Role.ADMIN && meeting.organizerId !== actorId) throw new ForbiddenException('Only the organizer or an administrator can change this meeting');
    return meeting;
  }

  private async resolveParticipants(organizerEmail: string, requested: ParticipantDto[]) {
    const seen = new Set<string>();
    const emails = requested.map((p) => p.email.trim().toLowerCase()).filter((email) => {
      if (email === organizerEmail.toLowerCase()) return false;
      if (seen.has(email)) throw new BadRequestException(`Participant ${email} appears more than once`);
      seen.add(email);
      return true;
    });
    const users = await this.prisma.user.findMany({ where: { email: { in: emails, mode: 'insensitive' } }, select: { id: true, email: true, displayName: true } });
    const usersByEmail = new Map(users.map((user) => [user.email.toLowerCase(), user]));
    return requested.filter((p) => p.email.trim().toLowerCase() !== organizerEmail.toLowerCase()).map((participant) => {
      const email = participant.email.trim().toLowerCase();
      const matched = usersByEmail.get(email);
      return {
        userId: participant.userId || matched?.id,
        email,
        displayName: participant.displayName || matched?.displayName,
        attendeeType: participant.attendeeType,
      };
    });
  }

  private toGraphPayload(meeting: {
    id: string; title: string; agenda?: string | null; objective?: string | null; problemToDiscuss?: string | null; description?: string | null;
    startsAt: Date; endsAt: Date; recurrence?: unknown; participants: Array<{ email: string; displayName?: string | null; attendeeType: AttendeeType }>;
  }): GraphEventPayload {
    const escape = (value?: string | null) => (value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
    const rows = [
      ['Agenda', meeting.agenda], ['Objective', meeting.objective], ['Problem to be Discussed', meeting.problemToDiscuss], ['Description', meeting.description],
    ].filter(([, value]) => value).map(([label, value]) => `<p><strong>${label}:</strong> ${escape(value)}</p>`).join('');
    return {
      subject: meeting.title,
      body: { contentType: 'HTML', content: `${rows}<p>Managed by Enterprise Scheduler.</p>` },
      start: { dateTime: meeting.startsAt.toISOString().slice(0, 19), timeZone: 'UTC' },
      end: { dateTime: meeting.endsAt.toISOString().slice(0, 19), timeZone: 'UTC' },
      attendees: meeting.participants.map((participant) => ({ emailAddress: { address: participant.email, name: participant.displayName || undefined }, type: participant.attendeeType === AttendeeType.REQUIRED ? 'required' : 'optional' })),
      isOnlineMeeting: true,
      onlineMeetingProvider: 'teamsForBusiness',
      allowNewTimeProposals: true,
      responseRequested: true,
      transactionId: meeting.id,
      ...(meeting.recurrence ? { recurrence: meeting.recurrence as Record<string, unknown> } : {}),
    };
  }

  private snapshot(meeting: { status?: MeetingStatus; title?: string; startsAt?: Date; endsAt?: Date; version?: number }) {
    return { status: meeting.status, title: meeting.title, startsAt: meeting.startsAt?.toISOString(), endsAt: meeting.endsAt?.toISOString(), version: meeting.version };
  }

  private recordHistory(meetingId: string, actorId: string, action: string, before?: Record<string, unknown>, after?: Record<string, unknown>) {
    return this.prisma.meetingHistory.create({ data: { meetingId, actorId, action, before: before as Prisma.InputJsonValue | undefined, after: after as Prisma.InputJsonValue | undefined } });
  }

  private audit(actorId: string, action: string, meetingId: string, metadata?: Record<string, unknown>) {
    return this.prisma.auditLog.create({ data: { actorId, action, entity: 'Meeting', entityId: meetingId, metadata: metadata as Prisma.InputJsonValue | undefined } });
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Unknown error';
  }
}
