import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { MeetingKind, MeetingStatus } from '@prisma/client';
import { SessionPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MeetingsService } from '../meetings/meetings.service';

@ApiTags('calendar')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard)
@Controller('calendar')
export class CalendarController {
  constructor(private readonly meetings: MeetingsService) {}

  /** The client selects day/week/month/agenda presentation; this endpoint returns a bounded event range. */
  @Get()
  events(@CurrentUser() user: SessionPayload, @Query('from') from: string, @Query('to') to: string, @Query('q') q?: string, @Query('kind') kind?: MeetingKind, @Query('status') status?: MeetingStatus) {
    return this.meetings.myMeetings(user.sub, { from, to, search: q, kind, status });
  }
}
