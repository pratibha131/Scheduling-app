import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GraphModule } from '../graph/graph.module';
import { WorkersModule } from '../workers/workers.module';
import { AvailabilityService } from './availability.service';
import { MeetingsController } from './meetings.controller';
import { MeetingsService } from './meetings.service';

@Module({
  imports: [AuthModule, GraphModule, WorkersModule],
  controllers: [MeetingsController],
  providers: [MeetingsService, AvailabilityService],
  exports: [MeetingsService],
})
export class MeetingsModule {}
