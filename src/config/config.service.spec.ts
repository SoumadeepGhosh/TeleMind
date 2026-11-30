import { ConfigService } from './config.service';

describe('ConfigService production validation', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('throws when DATA_ENCRYPTION_KEY is missing in production', () => {
    process.env['NODE_ENV'] = 'production';
    process.env['JWT_SECRET'] = 'a'.repeat(32);
    process.env['DATABASE_URL'] = 'postgresql://user:pass@localhost:5432/db';
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    process.env['CORS_ORIGIN'] = 'https://app.example.com';
    delete process.env['DATA_ENCRYPTION_KEY'];

    expect(() => new ConfigService()).toThrow(/DATA_ENCRYPTION_KEY/);
  });

  it('throws when CORS_ORIGIN is wildcard in production', () => {
    process.env['NODE_ENV'] = 'production';
    process.env['JWT_SECRET'] = 'a'.repeat(32);
    process.env['DATA_ENCRYPTION_KEY'] = 'b'.repeat(32);
    process.env['DATABASE_URL'] = 'postgresql://user:pass@localhost:5432/db';
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    process.env['CORS_ORIGIN'] = '*';

    expect(() => new ConfigService()).toThrow(/CORS_ORIGIN/);
  });

  it('initializes cleanly when all production variables are valid', () => {
    process.env['NODE_ENV'] = 'production';
    process.env['JWT_SECRET'] = 'a'.repeat(32);
    process.env['DATA_ENCRYPTION_KEY'] = 'b'.repeat(32);
    process.env['DATABASE_URL'] = 'postgresql://user:pass@localhost:5432/db';
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    process.env['CORS_ORIGIN'] = 'https://app.example.com';

    const cfg = new ConfigService();
    expect(cfg.corsOrigins).toEqual(['https://app.example.com']);
  });
});
