import { Injectable } from '@nestjs/common';
import * as dotenv from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

// Select `.env.production` when NODE_ENV comes from either the process or the
// base `.env` file. dotenv does not overwrite values injected by Docker/systemd.
const projectRoot = resolve(__dirname, '../../');
const baseEnvPath = resolve(projectRoot, '.env');
const baseEnv = existsSync(baseEnvPath) ? dotenv.parse(readFileSync(baseEnvPath)) : {};
const nodeEnv = process.env['NODE_ENV'] || baseEnv['NODE_ENV'];
const envFile = nodeEnv === 'production' ? '.env.production' : '.env';
dotenv.config({ path: resolve(projectRoot, envFile) });

@Injectable()
export class ConfigService {
  readonly port = parseInt(process.env['PORT'] || '3060', 10);
  readonly nodeEnv = process.env['NODE_ENV'] || 'development';
  readonly databaseUrl = process.env['DATABASE_URL'] || '';
  readonly redisUrl = process.env['REDIS_URL'] || 'redis://localhost:6379';
  readonly geminiApiKey = process.env['GEMINI_API_KEY'] || '';
  readonly geminiModel = process.env['GEMINI_MODEL'] || 'gemini-3.5-flash';
  readonly groqApiKey = process.env['GROQ_API_KEY'] || '';
  readonly groqModel = process.env['GROQ_MODEL'] || 'openai/gpt-oss-120b';
  readonly jwtSecret = process.env['JWT_SECRET'] || 'default-secret-change-in-production';
  readonly dataEncryptionKey = process.env['DATA_ENCRYPTION_KEY'] || '';
  readonly corsOrigins: string[] = (
    process.env['CORS_ORIGIN'] || 'http://localhost:3000,http://localhost:3001'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  constructor() {
    if (this.nodeEnv === 'production') {
      if (!process.env['JWT_SECRET'] || process.env['JWT_SECRET'].length < 32) {
        throw new Error('JWT_SECRET must be configured with at least 32 characters in production.');
      }
      if (!process.env['DATA_ENCRYPTION_KEY'] || process.env['DATA_ENCRYPTION_KEY'].length < 32) {
        throw new Error(
          'DATA_ENCRYPTION_KEY must be configured with at least 32 characters in production.',
        );
      }
      if (!this.databaseUrl) {
        throw new Error('DATABASE_URL must be configured in production.');
      }
      if (!process.env['REDIS_URL'] && !process.env['REDIS_HOST']) {
        throw new Error('REDIS_URL or REDIS_HOST must be configured in production.');
      }
      if (!process.env['CORS_ORIGIN'] || this.corsOrigins.includes('*')) {
        throw new Error(
          'CORS_ORIGIN must be configured with explicit allowed origins (not *) in production.',
        );
      }
    }
  }
}
