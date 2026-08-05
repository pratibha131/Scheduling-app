import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SessionPayload } from '../auth/auth.types';
import { GraphService } from './graph.service';

@ApiTags('organization')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard)
@Controller('organization')
export class GraphController {
  constructor(private readonly graph: GraphService) {}

  @Get('people')
  async people(@CurrentUser() user: SessionPayload, @Query('q') query: string) {
    return this.graph.findOrganizationUsers(user.sub, query || '');
  }
}
