import { BadRequestException } from '@nestjs/common';
import { MeetingKind } from '@prisma/client';
import { SchedulingPolicy } from '../src/meetings/scheduling-policy';

describe('SchedulingPolicy', () => {
  it('allows a Team Meeting on Tuesday with an explicit end time', () => {
    const range = SchedulingPolicy.buildRange({
      kind: MeetingKind.TEAM,
      startsAt: '2026-08-04T10:00:00+05:30',
      endsAt: '2026-08-04T12:00:00+05:30',
      timeZone: 'Asia/Kolkata',
    });
    expect(range.durationMinutes).toBe(120);
    expect(range.startsAt.toISOString()).toBe('2026-08-04T04:30:00.000Z');
  });

  it('rejects a Team Meeting on a day other than Tuesday', () => {
    expect(() => SchedulingPolicy.buildRange({
      kind: MeetingKind.TEAM,
      startsAt: '2026-08-03T10:00:00+05:30',
      endsAt: '2026-08-03T11:00:00+05:30',
      timeZone: 'Asia/Kolkata',
    })).toThrow(BadRequestException);
  });

  it.each([30, 45, 60])('allows the supported individual duration: %i minutes', (durationMinutes) => {
    const range = SchedulingPolicy.buildRange({
      kind: MeetingKind.INDIVIDUAL,
      startsAt: '2026-08-05T09:00:00+05:30',
      durationMinutes,
      timeZone: 'Asia/Kolkata',
    });
    expect(range.durationMinutes).toBe(durationMinutes);
  });

  it('rejects an unsupported individual duration and explicit end time', () => {
    expect(() => SchedulingPolicy.buildRange({
      kind: MeetingKind.INDIVIDUAL,
      startsAt: '2026-08-05T09:00:00+05:30',
      durationMinutes: 20,
      timeZone: 'Asia/Kolkata',
    })).toThrow('30, 45, or 60');
    expect(() => SchedulingPolicy.buildRange({
      kind: MeetingKind.INDIVIDUAL,
      startsAt: '2026-08-05T09:00:00+05:30',
      endsAt: '2026-08-05T10:00:00+05:30',
      durationMinutes: 30,
      timeZone: 'Asia/Kolkata',
    })).toThrow('duration, not an end time');
  });
});
