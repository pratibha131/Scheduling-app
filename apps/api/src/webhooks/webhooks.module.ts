import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GraphModule } from '../graph/graph.module';
import { WorkersModule } from '../workers/workers.module';
import { WebhooksController } from './webhooks.controller';

@Module({ imports: [AuthModule, GraphModule, WorkersModule], controllers: [WebhooksController] })
export class WebhooksModule {}
