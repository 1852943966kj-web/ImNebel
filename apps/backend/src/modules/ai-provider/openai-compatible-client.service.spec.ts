import {
  AiProviderAuthType,
  AiProviderRequestStatus,
  AiProviderType,
} from '../../database/enums/ai-provider.enums';
import { AiProviderClientError } from './ai-provider-client.error';
import { AiProviderRequestLimiterService } from './ai-provider-request-limiter.service';
import type { AiProviderInvocationSnapshot } from './ai-provider.types';
import { OpenAiCompatibleClientService } from './openai-compatible-client.service';

const snapshot = (
  overrides: Partial<AiProviderInvocationSnapshot> = {},
): AiProviderInvocationSnapshot => ({
  providerId: 'provider-1',
  providerCode: 'provider_1',
  providerName: 'Provider 1',
  providerType: AiProviderType.OPENAI_COMPATIBLE,
  baseUrl: 'https://api.example.com/v1',
  apiPath: '/chat/completions',
  defaultModel: 'model-1',
  authType: AiProviderAuthType.BEARER,
  authHeaderName: null,
  customHeaders: { 'x-tenant-id': 'tenant-1' },
  requestTimeoutMs: 30_000,
  maxResponseBytes: 1024 * 1024,
  requestsPerMinute: 100,
  maxConcurrency: 4,
  temperature: 0.2,
  maxOutputTokens: 4096,
  configRevision: '3',
  secretVersionId: 'secret-2',
  secretVersionNo: 2,
  apiKey: 'provider-super-secret-key',
  ...overrides,
});

function completionResponse(
  statusCode = 200,
  headers: Record<string, string> = {},
) {
  return {
    statusCode,
    headers,
    body: Buffer.from(
      JSON.stringify({
        id: 'completion-1',
        model: 'model-1-2026',
        choices: [
          {
            message: { role: 'assistant', content: '<html>dashboard</html>' },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 80,
          total_tokens: 200,
        },
      }),
    ),
  };
}

function createHarness(
  runtimeSnapshot = snapshot(),
  response: unknown = completionResponse(),
) {
  const providerService = {
    resolveForInvocation: jest.fn(async () => runtimeSnapshot),
    resolveForHealthCheck: jest.fn(async () => runtimeSnapshot),
    recordUsage: jest.fn(async () => undefined),
    recordHealthResult: jest.fn(async () => ({ applied: true })),
  };
  const endpoint = new URL('https://api.example.com/v1/chat/completions');
  const egressService = {
    resolve: jest.fn(async () => ({
      url: endpoint,
      hostname: 'api.example.com',
      address: '8.8.8.8',
      family: 4 as const,
      resolvedAddresses: [{ address: '8.8.8.8', family: 4 as const }],
    })),
  };
  const transport = {
    send: jest.fn(async () => response),
  };
  const client = new OpenAiCompatibleClientService(
    providerService as never,
    egressService as never,
    transport as never,
    new AiProviderRequestLimiterService(),
  );
  return { client, providerService, egressService, transport };
}

describe('OpenAiCompatibleClientService', () => {
  it('sends a pinned server-side request and records token usage without prompts or secrets', async () => {
    const harness = createHarness();
    const result = await harness.client.complete({
      providerId: 'provider-1',
      actorId: 'admin-1',
      operation: 'generate',
      messages: [
        { role: 'system', content: 'Create a dashboard.' },
        { role: 'user', content: 'Use the published semantic model.' },
      ],
    });

    expect(result).toMatchObject({
      providerId: 'provider-1',
      model: 'model-1-2026',
      content: '<html>dashboard</html>',
      finishReason: 'stop',
      usage: { promptTokens: 120, completionTokens: 80, totalTokens: 200 },
    });
    const request = harness.transport.send.mock.calls[0][0];
    expect(request.target).toMatchObject({
      address: '8.8.8.8',
      hostname: 'api.example.com',
    });
    expect(request.headers).toMatchObject({
      authorization: 'Bearer provider-super-secret-key',
      'x-tenant-id': 'tenant-1',
      'content-type': 'application/json',
    });
    expect(JSON.parse(request.body.toString('utf8'))).toMatchObject({
      model: 'model-1',
      temperature: 0.2,
      max_tokens: 4096,
      stream: false,
    });

    expect(harness.providerService.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'provider-1',
        secretVersionId: 'secret-2',
        configRevision: '3',
        operation: 'generate',
        requestStatus: AiProviderRequestStatus.SUCCESS,
        promptTokens: 120,
        completionTokens: 80,
        totalTokens: 200,
      }),
    );
    const usageJson = JSON.stringify(
      harness.providerService.recordUsage.mock.calls[0][0],
    );
    expect(usageJson).not.toContain('provider-super-secret-key');
    expect(usageJson).not.toContain('Create a dashboard');
    expect(usageJson).not.toContain('<html>dashboard</html>');
    expect(JSON.stringify(result)).not.toContain('provider-super-secret-key');
  });

  it('applies a controlled API key header only at the transport boundary', async () => {
    const harness = createHarness(
      snapshot({
        authType: AiProviderAuthType.API_KEY_HEADER,
        authHeaderName: 'x-api-key',
      }),
    );
    await harness.client.complete({
      messages: [{ role: 'user', content: 'Generate.' }],
    });
    const headers = harness.transport.send.mock.calls[0][0].headers;
    expect(headers['x-api-key']).toBe('provider-super-secret-key');
    expect(headers.authorization).toBeUndefined();
  });

  it.each([
    [302, {}, 'AI_PROVIDER_REDIRECT_FORBIDDEN', false, null],
    [401, {}, 'AI_PROVIDER_AUTHENTICATION_FAILED', false, null],
    [
      429,
      { 'retry-after': '2' },
      'AI_PROVIDER_UPSTREAM_RATE_LIMITED',
      true,
      2000,
    ],
    [503, {}, 'AI_PROVIDER_UPSTREAM_UNAVAILABLE', true, null],
  ] as const)(
    'maps upstream HTTP %s without exposing its response body',
    async (statusCode, headers, code, retryable, retryAfterMs) => {
      const harness = createHarness(snapshot(), {
        statusCode,
        headers,
        body: Buffer.from('upstream-secret-response-body'),
      });
      let caught: unknown;
      try {
        await harness.client.complete({
          messages: [{ role: 'user', content: 'Generate.' }],
        });
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({
        code,
        retryable,
        upstreamHttpStatus: statusCode,
        retryAfterMs,
      });
      expect(String(caught)).not.toContain('upstream-secret-response-body');
      expect(String(caught)).not.toContain('provider-super-secret-key');
      expect(harness.transport.send).toHaveBeenCalledTimes(1);
      expect(harness.providerService.recordUsage).toHaveBeenCalledWith(
        expect.objectContaining({
          requestStatus: AiProviderRequestStatus.ERROR,
          errorCode: code,
          httpStatus: statusCode,
        }),
      );
    },
  );

  it.each([
    ['AI_PROVIDER_TIMEOUT', 'timeout', true],
    ['AI_PROVIDER_RESPONSE_TOO_LARGE', 'protocol', false],
  ] as const)(
    'preserves diagnostic transport error %s',
    async (code, category, retryable) => {
      const harness = createHarness();
      harness.transport.send.mockRejectedValueOnce(
        new AiProviderClientError(code, category, retryable),
      );
      await expect(
        harness.client.complete({
          messages: [{ role: 'user', content: 'Generate.' }],
        }),
      ).rejects.toMatchObject({ code, category, retryable });
      expect(harness.providerService.recordUsage).toHaveBeenCalledWith(
        expect.objectContaining({
          requestStatus: AiProviderRequestStatus.ERROR,
          errorCode: code,
        }),
      );
    },
  );

  it('rejects a sensitive header even if invalid data bypassed the management service', async () => {
    const harness = createHarness(
      snapshot({ customHeaders: { authorization: 'Bearer injected' } }),
    );
    await expect(
      harness.client.complete({
        messages: [{ role: 'user', content: 'Generate.' }],
      }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_CUSTOM_HEADERS_INVALID',
      category: 'security',
    });
    expect(harness.transport.send).not.toHaveBeenCalled();
  });

  it('returns an unhealthy connection result and persists a safe diagnostic', async () => {
    const harness = createHarness(snapshot(), {
      statusCode: 401,
      headers: {},
      body: Buffer.from('invalid-key-details'),
    });
    await expect(
      harness.client.testConnection('provider-1', 'admin-1'),
    ).resolves.toMatchObject({
      healthy: false,
      providerId: 'provider-1',
      errorCode: 'AI_PROVIDER_AUTHENTICATION_FAILED',
      httpStatus: 401,
      applied: true,
    });
    expect(harness.providerService.recordHealthResult).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'provider-1' }),
      expect.objectContaining({
        healthy: false,
        checkedBy: 'admin-1',
        errorCode: 'AI_PROVIDER_AUTHENTICATION_FAILED',
        diagnostic: {
          category: 'authentication',
          retryable: false,
          retryAfterMs: null,
        },
      }),
    );
    expect(
      JSON.stringify(harness.providerService.recordHealthResult.mock.calls[0]),
    ).not.toContain('invalid-key-details');
  });

  it('fails closed when a successful call cannot persist its usage record', async () => {
    const harness = createHarness();
    harness.providerService.recordUsage.mockRejectedValueOnce(
      new Error('database unavailable'),
    );
    await expect(
      harness.client.complete({
        messages: [{ role: 'user', content: 'Generate.' }],
      }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_USAGE_LOG_FAILED',
      category: 'audit',
    });
  });

  it('rejects an invalid successful response as a protocol error', async () => {
    const harness = createHarness(snapshot(), {
      statusCode: 200,
      headers: {},
      body: Buffer.from('{"choices":[]}'),
    });
    await expect(
      harness.client.complete({
        messages: [{ role: 'user', content: 'Generate.' }],
      }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_RESPONSE_INVALID',
      category: 'protocol',
    });
  });

  it('propagates cancellation to transport and audits the failed request', async () => {
    const harness = createHarness();
    const controller = new AbortController();
    harness.transport.send.mockImplementationOnce(async (request) => {
      expect(request.signal).toBe(controller.signal);
      throw new AiProviderClientError(
        'AI_PROVIDER_REQUEST_CANCELLED',
        'cancelled',
        false,
      );
    });

    await expect(
      harness.client.complete({
        messages: [{ role: 'user', content: 'Generate.' }],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_REQUEST_CANCELLED',
      category: 'cancelled',
    });
    expect(harness.providerService.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        requestStatus: AiProviderRequestStatus.ERROR,
        errorCode: 'AI_PROVIDER_REQUEST_CANCELLED',
      }),
    );
  });

  it('refuses a queued invocation when the provider revision changed', async () => {
    const harness = createHarness();
    await expect(
      harness.client.complete({
        messages: [{ role: 'user', content: 'Generate.' }],
        expectedConfigRevision: '2',
      }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_CONFIG_REVISION_CHANGED',
      retryable: false,
    });
    expect(harness.transport.send).not.toHaveBeenCalled();
  });

  it('caps the provider request timeout by the caller deadline', async () => {
    const harness = createHarness();
    await harness.client.complete({
      messages: [{ role: 'user', content: 'Generate.' }],
      timeoutMs: 1200,
    });
    expect(
      harness.transport.send.mock.calls[0][0].timeoutMs,
    ).toBeLessThanOrEqual(1200);
  });
});
