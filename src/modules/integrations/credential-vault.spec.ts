import { decryptCredential, encryptCredential } from './credential-vault';

describe('credential-vault', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, DATA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('encrypts and decrypts a Telegram bot token round-trip', () => {
    const token = '123456789:AAH_test_bot_token_value';
    const encrypted = encryptCredential(token);
    expect(encrypted).not.toContain(token);
    expect(decryptCredential(encrypted)).toBe(token);
  });

  it('throws on malformed encrypted payload', () => {
    expect(() => decryptCredential('invalid-payload')).toThrow(/invalid format/i);
  });
});
