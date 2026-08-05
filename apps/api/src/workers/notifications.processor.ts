import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { MeetingStatus, NotificationKind } from '@prisma/client';
import { Job } from 'bullmq';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
@Processor('notifications')
export class NotificationsProcessor extends WorkerHost {
  constructor(private readonly prisma: PrismaService, private readonly graph: GraphService) { super(); }

  async process(job: Job<{ meetingId?: string; kind?: NotificationKind; eventId?: string; resource?: string }>) {
    if (job.name !== 'send-reminder') return;
    const { meetingId, kind } = job.data;
    if (!meetingId || !kind) return;
    const notification = await this.prisma.notification.findUnique({
      where: { meetingId_kind: { meetingId, kind } },
      include: { meeting: { include: { organizer: true, participants: true } } },
    });
    if (!notification || notification.sentAt || notification.meeting.status !== MeetingStatus.SCHEDULED) return;
    const meeting = notification.meeting;
    const recipients = meeting.participants.filter((participant) => participant.responseStatus !== 'DECLINED').map((participant) => participant.email);
    try {
      await this.graph.sendReminder(meeting.organizerId, recipients, `Reminder: ${meeting.title}`, this.reminderHtml(meeting, kind));
      await this.prisma.notification.update({ where: { id: notification.id }, data: { sentAt: new Date(), attempts: { increment: 1 } } });
    } catch (error) {
      await this.prisma.notification.update({ where: { id: notification.id }, data: { attempts: { increment: 1 }, failedAt: new Date() } });
      throw error;
    }
  }

  private reminderHtml(meeting: { title: string; startsAt: Date; teamsJoinUrl: string | null; agenda: string | null; objective: string | null }, kind: NotificationKind) {
    const label: Record<NotificationKind, string> = {
      INVITATION: 'Invitation', REMINDER_24H: '24-hour reminder', REMINDER_1H: '1-hour reminder', REMINDER_15M: '15-minute reminder',
    };
    return `<h2>${this.escape(meeting.title)}</h2><p>${label[kind]} for ${meeting.startsAt.toUTCString()}.</p>${meeting.agenda ? `<p><strong>Agenda:</strong> ${this.escape(meeting.agenda)}</p>` : ''}${meeting.objective ? `<p><strong>Objective:</strong> ${this.escape(meeting.objective)}</p>` : ''}${meeting.teamsJoinUrl ? `<p><a href="${this.escape(meeting.teamsJoinUrl)}">Join Microsoft Teams meeting</a></p>` : ''}`;
  }

  private escape(value: string) { return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!)); }
}
