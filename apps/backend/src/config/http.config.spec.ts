import { getCorsOptions, getGlobalValidationPipeOptions } from './http.config';

describe('HTTP runtime config', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects non-whitelisted payload fields globally', () => {
    expect(getGlobalValidationPipeOptions()).toEqual(expect.objectContaining({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
  });

  it('does not allow wildcard CORS in production without explicit origins', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ORIGINS;

    expect(() => getCorsOptions()).toThrow('CORS_ORIGINS');
  });

  it('uses an explicit production CORS whitelist from CORS_ORIGINS', () => {
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://admin.example.com, https://portal.example.com';

    expect(getCorsOptions()).toEqual(expect.objectContaining({
      origin: ['https://admin.example.com', 'https://portal.example.com'],
      credentials: true,
    }));
  });
});
