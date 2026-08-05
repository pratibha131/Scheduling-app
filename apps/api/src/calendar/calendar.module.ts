import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MeetingsModule } from '../meetings/meetings.module';
import { CalendarController } from './calendar.controller';

@Module({ imports: [AuthModule, MeetingsModule], controllers: [CalendarController] })
export class CalendarModule {}
