import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { MeetingKind, MeetingStatus, Role } from '@prisma/client';
import { SessionPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AvailableSlotsDto, CreateMeetingDto, UpdateMeetingDto } from './meeting.dto';
import { MeetingsService } from './meetings.service';

@ApiTags('meetings')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard)
@Controller('meetings')
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService) {}

  @Get()
  list(@CurrentUser() user: SessionPayload, @Query('from') from?: string, @Query('to') to?: string, @Query('q') search?: string, @Query('kind') kind?: MeetingKind, @Query('status') status?: MeetingStatus) {
    return this.meetings.myMeetings(user.sub, { from, to, search, kind, status });
  }

  @Post()
  create(@CurrentUser() user: SessionPayload, @Body() dto: CreateMeetingDto) {
    return this.meetings.create(user.sub, dto);
  }

  @Post('individual-slots')
  availableIndividualSlots(@CurrentUser() user: SessionPayload, @Body() dto: AvailableSlotsDto) {
    return this.meetings.individualSlots(user.sub, dto);
  }

  @Get(':id')
  details(@Param('id') id: string) {
    return this.meetings.details(id);
  }

  @Patch(':id')
  update(@CurrentUser() user: SessionPayload, @Param('id') id: string, @Body() dto: UpdateMeetingDto) {
    return this.meetings.update(user.sub, user.role, id, dto);
  }

  @Delete(':id')
  cancel(@CurrentUser() user: SessionPayload, @Param('id') id: string, @Query('expectedVersion') expectedVersion: string, @Query('reason') reason?: string) {
    return this.meetings.cancel(user.sub, user.role, id, Number(expectedVersion), reason);
  }
}
