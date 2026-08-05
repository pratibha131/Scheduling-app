import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module';
import { CalendarSyncProcessor } from './calendar-sync.processor';
import { NotificationsProcessor } from './notifications.processor';
import { NotificationsQueueService } from './notifications-queue.service';

@Module({
  imports: [BullModule.registerQueue({ name: 'notifications' }, { name: 'calendar-sync' }), GraphModule],
  providers: [NotificationsQueueService, NotificationsProcessor, CalendarSyncProcessor],
  exports: [NotificationsQueueService],
})
export class WorkersModule {}
