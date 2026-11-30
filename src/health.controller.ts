import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './modules/database/prisma.service';
import { DOCUMENT_QUEUE_NAME } from './modules/queue/queue.constants';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DOCUMENT_QUEUE_NAME) private readonly docQueue: Queue,
  ) {}

  @Get()
  async check() {
    let database: 'up' | 'down' = 'down';
    let redis: 'up' | 'down' = 'down';

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      database = 'up';
    } catch {
      database = 'down';
    }

    try {
      const client = (await this.docQueue.client) as unknown as { ping?: () => Promise<string> };
      const pong = client.ping ? await client.ping() : 'PONG';
      redis = pong === 'PONG' ? 'up' : 'down';
    } catch {
      redis = 'down';
    }

    const payload = {
      status: database === 'up' && redis === 'up' ? 'ok' : 'error',
      database,
      redis,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    if (payload.status !== 'ok') {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
