import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { NotificationKind } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsQueueService {
  constructor(
    @InjectQueue('notifications') private readonly queue: Queue,
    @InjectQueue('calendar-sync') private readonly syncQueue: Queue,
    private readonly prisma: PrismaService,
  ) {}

  async scheduleReminders(meetingId: string, startsAt: Date) {
    const reminders: Array<[NotificationKind, number]> = [
      [NotificationKind.REMINDER_24H, 24 * 60 * 60 * 1000],
      [NotificationKind.REMINDER_1H, 60 * 60 * 1000],
      [NotificationKind.REMINDER_15M, 15 * 60 * 1000],
    ];
    await Promise.all(reminders.map(async ([kind, advance]) => {
      const scheduledAt = new Date(startsAt.getTime() - advance);
      await this.prisma.notification.upsert({
        where: { meetingId_kind: { meetingId, kind } },
        create: { meetingId, kind, scheduledAt },
        update: { scheduledAt, sentAt: null, failedAt: null, attempts: 0 },
      });
      const jobId = `reminder:${meetingId}:${kind}`;
      const existing = await this.queue.getJob(jobId);
      if (existing) await existing.remove();
      await this.queue.add('send-reminder', { meetingId, kind }, {
        jobId,
        delay: Math.max(0, scheduledAt.getTime() - Date.now()),
        attempts: 5,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: true,
        removeOnFail: 100,
      });
    }));
  }

  enqueueCalendarSync(change: { eventId?: string; resource?: string }) {
    return this.syncQueue.add('calendar-change', change, { attempts: 5, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: true, removeOnFail: 100 });
  }
}
