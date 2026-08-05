import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { MeetingStatus, Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('admin')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('meetings')
  meetings(@Query('q') q?: string, @Query('status') status?: MeetingStatus, @Query('take') take = '100') {
    return this.prisma.meeting.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { agenda: { contains: q, mode: 'insensitive' } }, { participants: { some: { email: { contains: q, mode: 'insensitive' } } } }] } : {}),
      },
      include: { organizer: { select: { displayName: true, email: true } }, project: true, participants: true },
      orderBy: { startsAt: 'desc' },
      take: Math.min(Number(take) || 100, 500),
    });
  }

  @Get('audit-logs')
  audit(@Query('entityId') entityId?: string, @Query('take') take = '100') {
    return this.prisma.auditLog.findMany({
      where: entityId ? { entityId } : undefined,
      include: { actor: { select: { displayName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(take) || 100, 500),
    });
  }

  @Get('analytics')
  async analytics() {
    const [byStatus, byKind, totalUsers, conflicts] = await Promise.all([
      this.prisma.meeting.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.meeting.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.meetingHistory.count({ where: { action: 'GRAPH_CREATE_FAILED' } }),
    ]);
    return { totalUsers, byStatus, byKind, failedSchedulingAttempts: conflicts };
  }
}
