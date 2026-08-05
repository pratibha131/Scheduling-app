import { Injectable } from '@nestjs/common';
import { AvailabilityStatus, MeetingStatus } from '@prisma/client';
import { DateTime } from 'luxon';
import { GraphSchedule, GraphScheduleItem } from '../graph/graph.types';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';
import { ParticipantDto } from './meeting.dto';

export interface AvailabilityResult {
  email: string;
  status: AvailabilityStatus;
  conflicts: Array<{ start: string; end: string; status: string }>;
}

@Injectable()
export class AvailabilityService {
  constructor(private readonly graph: GraphService, private readonly prisma: PrismaService) {}

  async check(userId: string, emails: string[], startsAt: Date, endsAt: Date): Promise<AvailabilityResult[]> {
    const schedules = await this.graph.getSchedule(userId, emails, startsAt, endsAt);
    const map = new Map(schedules.map((schedule) => [schedule.scheduleId.toLowerCase(), schedule]));
    return emails.map((email) => this.fromSchedule(email, map.get(email.toLowerCase()), startsAt, endsAt));
  }

  async suggestedSlots(userId: string, emails: string[], from: Date, durationMinutes: number, timeZone: string): Promise<string[]> {
    const start = DateTime.fromJSDate(from).setZone(timeZone).plus({ minutes: 15 }).startOf('minute');
    const through = start.plus({ days: 7 });
    const schedules = await this.graph.getSchedule(userId, emails, start.toUTC().toJSDate(), through.toUTC().toJSDate());
    const scheduleByEmail = new Map(schedules.map((s) => [s.scheduleId.toLowerCase(), s]));
    const suggestions: string[] = [];
    for (let cursor = start; cursor < through && suggestions.length < 3; cursor = cursor.plus({ minutes: 15 })) {
      if (cursor.hour < 9 || cursor.hour >= 17 || cursor.weekday > 5) continue;
      const end = cursor.plus({ minutes: durationMinutes });
      if (end.hour > 17 || end > through) continue;
      const available = emails.every((email) => this.fromSchedule(email, scheduleByEmail.get(email.toLowerCase()), cursor.toUTC().toJSDate(), end.toUTC().toJSDate()).status === AvailabilityStatus.AVAILABLE);
      if (available) suggestions.push(cursor.toISO()!);
    }
    return suggestions;
  }

  async individualSlots(userId: string, organizerEmail: string, dto: { date: string; durationMinutes: number; timeZone: string; participants: ParticipantDto[] }): Promise<string[]> {
    const day = DateTime.fromISO(dto.date, { zone: dto.timeZone });
    const opening = day.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
    const closing = day.set({ hour: 17, minute: 0, second: 0, millisecond: 0 });
    const emails = [...new Set([organizerEmail, ...dto.participants.map((p) => p.email.toLowerCase())])];
    const schedules = await this.graph.getSchedule(userId, emails, opening.toUTC().toJSDate(), closing.toUTC().toJSDate());
    const byEmail = new Map(schedules.map((s) => [s.scheduleId.toLowerCase(), s]));
    const localMeetings = await this.prisma.meeting.findMany({
      where: {
        status: MeetingStatus.SCHEDULED,
        startsAt: { lt: closing.toUTC().toJSDate() },
        endsAt: { gt: opening.toUTC().toJSDate() },
        OR: [
          { organizer: { email: { in: emails, mode: 'insensitive' } } },
          { participants: { some: { email: { in: emails, mode: 'insensitive' } } } },
        ],
      },
      select: { startsAt: true, endsAt: true },
    });
    const output: string[] = [];
    for (let slot = opening; slot.plus({ minutes: dto.durationMinutes }) <= closing; slot = slot.plus({ minutes: 15 })) {
      const end = slot.plus({ minutes: dto.durationMinutes });
      const graphFree = emails.every((email) => this.fromSchedule(email, byEmail.get(email.toLowerCase()), slot.toUTC().toJSDate(), end.toUTC().toJSDate()).status === AvailabilityStatus.AVAILABLE);
      const localFree = !localMeetings.some((meeting) => meeting.startsAt < end.toUTC().toJSDate() && meeting.endsAt > slot.toUTC().toJSDate());
      if (graphFree && localFree) output.push(slot.toISO()!);
    }
    return output;
  }

  private fromSchedule(email: string, schedule: GraphSchedule | undefined, startsAt: Date, endsAt: Date): AvailabilityResult {
    if (!schedule) return { email, status: AvailabilityStatus.UNKNOWN, conflicts: [] };
    const conflicts = (schedule.scheduleItems || [])
      .filter((item) => this.overlaps(item, startsAt, endsAt))
      .map((item) => ({ start: item.start.dateTime, end: item.end.dateTime, status: item.status }));
    const status = conflicts.reduce<AvailabilityStatus>((current, item) => this.moreRestrictive(current, this.mapGraphStatus(item.status)), AvailabilityStatus.AVAILABLE);
    return { email, status, conflicts };
  }

  private overlaps(item: GraphScheduleItem, startsAt: Date, endsAt: Date) {
    const start = DateTime.fromISO(item.start.dateTime, { zone: item.start.timeZone || 'UTC' }).toUTC().toJSDate();
    const end = DateTime.fromISO(item.end.dateTime, { zone: item.end.timeZone || 'UTC' }).toUTC().toJSDate();
    return start < endsAt && end > startsAt;
  }

  private mapGraphStatus(status: string): AvailabilityStatus {
    switch (status.toLowerCase()) {
      case 'free': return AvailabilityStatus.AVAILABLE;
      case 'tentative': return AvailabilityStatus.TENTATIVE;
      case 'oof':
      case 'outofoffice': return AvailabilityStatus.OUT_OF_OFFICE;
      case 'busy':
      case 'workingelsewhere': return AvailabilityStatus.BUSY;
      default: return AvailabilityStatus.UNKNOWN;
    }
  }

  private moreRestrictive(a: AvailabilityStatus, b: AvailabilityStatus): AvailabilityStatus {
    const priority: Record<AvailabilityStatus, number> = {
      [AvailabilityStatus.AVAILABLE]: 0,
      [AvailabilityStatus.TENTATIVE]: 1,
      [AvailabilityStatus.UNKNOWN]: 2,
      [AvailabilityStatus.BUSY]: 3,
      [AvailabilityStatus.OUT_OF_OFFICE]: 4,
    };
    return priority[b] > priority[a] ? b : a;
  }
}
