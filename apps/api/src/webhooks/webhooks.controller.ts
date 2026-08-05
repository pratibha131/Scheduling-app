import { Body, Controller, Get, HttpCode, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SessionPayload } from '../auth/auth.types';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsQueueService } from '../workers/notifications-queue.service';

interface GraphNotification {
  subscriptionId?: string;
  clientState?: string;
  resource?: string;
  resourceData?: { id?: string };
}

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly config: ConfigService,
    private readonly graph: GraphService,
    private readonly prisma: PrismaService,
    private readonly queue: NotificationsQueueService,
  ) {}

  @Post('graph/calendar')
  @ApiExcludeEndpoint()
  async graphCalendar(@Query('validationToken') validationToken: string | undefined, @Body() body: { value?: GraphNotification[] }, @Res() response: Response) {
    if (validationToken) return response.type('text/plain').status(200).send(validationToken);
    const expected = this.config.get<string>('GRAPH_WEBHOOK_CLIENT_STATE');
    const valid = (body.value || []).filter((notification) => this.isExpectedClientState(notification.clientState, expected));
    await Promise.all(valid.map(async (notification) => {
      if (!notification.subscriptionId) return;
      const subscription = await this.prisma.graphSubscription.findUnique({ where: { graphId: notification.subscriptionId } });
      if (subscription) await this.queue.enqueueCalendarSync({ eventId: notification.resourceData?.id, resource: notification.resource });
    }));
    return response.status(202).send();
  }

  @Post('graph/calendar/subscription')
  @ApiCookieAuth()
  @UseGuards(JwtAuthGuard)
  async createSubscription(@CurrentUser() user: SessionPayload) {
    const notificationUrl = this.config.getOrThrow<string>('GRAPH_WEBHOOK_URL');
    const clientState = this.config.getOrThrow<string>('GRAPH_WEBHOOK_CLIENT_STATE');
    const result = await this.graph.createCalendarSubscription(user.sub, notificationUrl, clientState);
    return this.prisma.graphSubscription.upsert({
      where: { graphId: result.id },
      create: { userId: user.sub, graphId: result.id, resource: result.resource, expiresAt: new Date(result.expirationDateTime), clientStateHash: this.hashClientState(clientState) },
      update: { resource: result.resource, expiresAt: new Date(result.expirationDateTime), clientStateHash: this.hashClientState(clientState) },
    });
  }

  @Get('graph/calendar/subscription/renew')
  @ApiCookieAuth()
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  async renewSubscriptions(@CurrentUser() user: SessionPayload) {
    const subscriptions = await this.prisma.graphSubscription.findMany({ where: { userId: user.sub } });
    return Promise.all(subscriptions.map(async (subscription) => {
      const renewed = await this.graph.renewSubscription(user.sub, subscription.graphId);
      return this.prisma.graphSubscription.update({ where: { id: subscription.id }, data: { expiresAt: new Date(renewed.expirationDateTime) } });
    }));
  }

  private isExpectedClientState(value: string | undefined, expected: string | undefined) {
    if (!value || !expected) return false;
    const left = Buffer.from(value);
    const right = Buffer.from(expected);
    return left.length === right.length && timingSafeEqual(left, right);
  }

  private hashClientState(value: string) { return require('crypto').createHash('sha256').update(value).digest('hex'); }
}
