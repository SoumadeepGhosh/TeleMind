import { Injectable } from '@nestjs/common';
import * as dotenv from 'dotenv';

dotenv.config();

@Injectable()
export class ConfigService {
  readonly port = parseInt(process.env['PORT'] || '3060', 10);
  readonly nodeEnv = process.env['NODE_ENV'] || 'development';
  readonly databaseUrl = process.env['DATABASE_URL'] || '';
  readonly directUrl = process.env['DIRECT_URL'] || '';
  readonly redisUrl = process.env['REDIS_URL'] || 'redis://localhost:6379';
  readonly corsOrigins = (process.env['CORS_ORIGIN'] || (this.nodeEnv === 'production' ? '' : 'http://localhost:3000'))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  readonly queueDashboardUsername = process.env['QUEUE_DASHBOARD_USERNAME'] || '';
  readonly queueDashboardPassword = process.env['QUEUE_DASHBOARD_PASSWORD'] || '';
  readonly geminiApiKey = process.env['GEMINI_API_KEY'] || '';
  readonly geminiModel = process.env['GEMINI_MODEL'] || 'gemini-3.5-flash';
  readonly groqApiKey = process.env['GROQ_API_KEY'] || '';
  readonly groqModel = process.env['GROQ_MODEL'] || 'openai/gpt-oss-120b';
  readonly telegramBotToken = process.env['TELEGRAM_BOT_TOKEN']?.trim() || '';
  readonly jwtSecret = process.env['JWT_SECRET'] || 'default-secret-change-in-production';

  constructor() {
    if (this.nodeEnv === 'production') {
      if (!process.env['JWT_SECRET'] || process.env['JWT_SECRET'].length < 32) {
        throw new Error('JWT_SECRET must be configured with at least 32 characters in production.');
      }
      if (!process.env['DATA_ENCRYPTION_KEY']) {
        throw new Error('DATA_ENCRYPTION_KEY must be configured in production.');
      }
      if (!this.databaseUrl || !this.directUrl) {
        throw new Error('DATABASE_URL and DIRECT_URL must be configured in production.');
      }
    }
  }
}
