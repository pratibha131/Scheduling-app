import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { CalendarModule } from './calendar/calendar.module';
import { GraphModule } from './graph/graph.module';
import { HealthController } from './health.controller';
import { MeetingsModule } from './meetings/meetings.module';
import { PrismaModule } from './prisma/prisma.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { WorkersModule } from './workers/workers.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redis = new URL(config.get<string>('REDIS_URL') || 'redis://localhost:6379');
        return {
          connection: {
            host: redis.hostname,
            port: Number(redis.port || 6379),
            username: redis.username || undefined,
            password: redis.password || undefined,
          },
        };
      },
    }),
    PrismaModule,
    AuthModule,
    GraphModule,
    MeetingsModule,
    CalendarModule,
    AdminModule,
    WorkersModule,
    WebhooksModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
