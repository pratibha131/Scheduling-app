import { BadRequestException } from '@nestjs/common';
import { MeetingKind } from '@prisma/client';
import { DateTime } from 'luxon';

export interface SchedulingInput {
  kind: MeetingKind;
  startsAt: string;
  endsAt?: string;
  durationMinutes?: number;
  timeZone: string;
}

export interface MeetingRange {
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  timeZone: string;
}

/** Pure business rules, kept framework-free for deterministic tests. */
export class SchedulingPolicy {
  static buildRange(input: SchedulingInput): MeetingRange {
    if (!DateTime.now().setZone(input.timeZone).isValid) throw new BadRequestException('Invalid IANA time zone');
    const start = DateTime.fromISO(input.startsAt, { setZone: true });
    if (!start.isValid) throw new BadRequestException('startsAt must be an ISO 8601 date-time with an offset');
    const localStart = start.setZone(input.timeZone);

    if (input.kind === MeetingKind.TEAM) {
      if (localStart.weekday !== 2) throw new BadRequestException('Team Meetings can only be scheduled on Tuesdays');
      if (!input.endsAt) throw new BadRequestException('Team Meetings require an end time');
      if (input.durationMinutes !== undefined) throw new BadRequestException('Team Meetings use start and end times, not a duration');
      const end = DateTime.fromISO(input.endsAt, { setZone: true });
      if (!end.isValid || end <= start) throw new BadRequestException('end time must be later than start time');
      return { startsAt: start.toUTC().toJSDate(), endsAt: end.toUTC().toJSDate(), durationMinutes: Math.round(end.diff(start, 'minutes').minutes), timeZone: input.timeZone };
    }

    if (![30, 45, 60].includes(input.durationMinutes || 0)) {
      throw new BadRequestException('Individual Meetings must be 30, 45, or 60 minutes');
    }
    if (input.endsAt) throw new BadRequestException('Individual Meetings use a duration, not an end time');
    const end = start.plus({ minutes: input.durationMinutes });
    return { startsAt: start.toUTC().toJSDate(), endsAt: end.toUTC().toJSDate(), durationMinutes: input.durationMinutes!, timeZone: input.timeZone };
  }
}
