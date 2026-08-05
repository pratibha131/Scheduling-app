import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { MeetingStatus, ResponseStatus } from '@prisma/client';
import { Job } from 'bullmq';
import { GraphError } from '../graph/graph-error';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
@Processor('calendar-sync')
export class CalendarSyncProcessor extends WorkerHost {
  constructor(private readonly prisma: PrismaService, private readonly graph: GraphService) { super(); }

  async process(job: Job<{ eventId?: string; resource?: string }>) {
    if (job.name !== 'calendar-change') return;
    const eventId = job.data.eventId || this.eventIdFromResource(job.data.resource);
    if (!eventId) return;
    const meeting = await this.prisma.meeting.findUnique({ where: { graphEventId: eventId }, include: { participants: true } });
    if (!meeting) return;
    try {
      const event = await this.graph.getCalendarMeeting(meeting.organizerId, eventId);
      await this.prisma.$transaction([
        this.prisma.meeting.update({ where: { id: meeting.id }, data: { teamsJoinUrl: event.onlineMeeting?.joinUrl || meeting.teamsJoinUrl, onlineMeetingId: event.onlineMeeting?.id || meeting.onlineMeetingId } }),
        ...((event.attendees || []).map((attendee) => this.prisma.meetingParticipant.updateMany({
          where: { meetingId: meeting.id, email: { equals: attendee.emailAddress.address, mode: 'insensitive' } },
          data: { responseStatus: this.mapResponse(attendee.status.response), respondedAt: attendee.status.time ? new Date(attendee.status.time) : null, graphResponse: attendee.status.response },
        }))),
      ]);
      await this.prisma.auditLog.create({ data: { action: 'MEETING.CALENDAR_SYNCED', entity: 'Meeting', entityId: meeting.id, metadata: { graphEventId: eventId } } });
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) {
        await this.prisma.meeting.update({ where: { id: meeting.id }, data: { status: MeetingStatus.CANCELLED, cancelledAt: new Date(), cancellationReason: 'Removed in Microsoft 365' } });
        return;
      }
      throw error;
    }
  }

  private eventIdFromResource(resource?: string) { return resource?.split('/').pop(); }

  private mapResponse(response: string): ResponseStatus {
    switch (response.toLowerCase()) {
      case 'accepted': return ResponseStatus.ACCEPTED;
      case 'tentativelyaccepted':
      case 'tentative': return ResponseStatus.TENTATIVE;
      case 'declined': return ResponseStatus.DECLINED;
      case 'none': return ResponseStatus.NONE;
      default: return ResponseStatus.NOT_RESPONDED;
    }
  }
}
