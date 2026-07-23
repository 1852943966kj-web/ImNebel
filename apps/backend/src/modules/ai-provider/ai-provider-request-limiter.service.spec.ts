import { AiProviderRequestLimiterService } from './ai-provider-request-limiter.service';

describe('AiProviderRequestLimiterService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('rejects requests above the provider concurrency limit and releases once', () => {
    const limiter = new AiProviderRequestLimiterService();
    const release = limiter.acquire('provider-1', 60, 1);
    expect(() => limiter.acquire('provider-1', 60, 1)).toThrow(
      expect.objectContaining({
        code: 'AI_PROVIDER_CONCURRENCY_LIMIT_EXCEEDED',
      }),
    );
    release();
    release();
    expect(() => limiter.acquire('provider-1', 60, 1)).not.toThrow();
  });

  it('enforces a rolling minute request limit', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const limiter = new AiProviderRequestLimiterService();
    limiter.acquire('provider-1', 1, 2)();
    expect(() => limiter.acquire('provider-1', 1, 2)).toThrow(
      expect.objectContaining({
        code: 'AI_PROVIDER_LOCAL_RATE_LIMITED',
        retryAfterMs: 60_000,
      }),
    );
    now.mockReturnValue(61_001);
    expect(() => limiter.acquire('provider-1', 1, 2)).not.toThrow();
  });
});
