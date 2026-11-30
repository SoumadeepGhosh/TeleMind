import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns ok when both database and redis respond', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) } as never;
    const queue = { client: Promise.resolve({ ping: jest.fn().mockResolvedValue('PONG') }) } as never;

    const controller = new HealthController(prisma, queue);
    const result = await controller.check();

    expect(result.status).toBe('ok');
    expect(result.database).toBe('up');
    expect(result.redis).toBe('up');
  });

  it('throws ServiceUnavailableException when database is down', async () => {
    const prisma = { $queryRaw: jest.fn().mockRejectedValue(new Error('DB down')) } as never;
    const queue = { client: Promise.resolve({ ping: jest.fn().mockResolvedValue('PONG') }) } as never;

    const controller = new HealthController(prisma, queue);
    await expect(controller.check()).rejects.toThrow(ServiceUnavailableException);
  });
});
