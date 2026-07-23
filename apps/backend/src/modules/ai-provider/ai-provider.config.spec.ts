import { BadRequestException } from '@nestjs/common';
import {
  buildAiProviderEndpoint,
  normalizeAiProviderConfig,
  normalizeCustomHeaders,
} from './ai-provider.config';

const baseConfig = {
  providerCode: 'provider_1',
  providerName: 'Provider 1',
  providerType: 'openai_compatible' as const,
  baseUrl: 'https://api.example.com/v1',
  apiPath: '/chat/completions',
  defaultModel: 'model-1',
  authType: 'bearer' as const,
};

describe('AI Provider configuration security', () => {
  it.each([
    'authorization',
    'host',
    'cookie',
    'forwarded',
    'x-forwarded-for',
    'proxy-authorization',
    'api-key',
    'x-api-key',
    'x-auth-token',
    'x-client-secret',
    'x-credential-id',
  ])('rejects the sensitive custom header %s', (header) => {
    expect(() => normalizeCustomHeaders({ [header]: 'secret-value' })).toThrow(
      BadRequestException,
    );
  });

  it('rejects header injection and accepts controlled routing headers', () => {
    expect(() =>
      normalizeCustomHeaders({ 'x-tenant-id': 'tenant\r\nHost: internal' }),
    ).toThrow(BadRequestException);
    expect(
      normalizeCustomHeaders({
        'X-Tenant-Id': 'tenant-1',
        'OpenAI-Organization': 'org-1',
      }),
    ).toEqual({
      'x-tenant-id': 'tenant-1',
      'openai-organization': 'org-1',
    });
  });

  it.each([
    'http://api.example.com/v1',
    'https://user:password@api.example.com/v1',
    'https://api.example.com/v1?token=secret',
    'https://api.example.com/v1#fragment',
  ])('rejects an unsafe Base URL: %s', (baseUrl) => {
    expect(() => normalizeAiProviderConfig({ ...baseConfig, baseUrl })).toThrow(
      BadRequestException,
    );
  });

  it('joins a versioned Base URL and an API path without changing the host', () => {
    expect(
      buildAiProviderEndpoint(
        'https://api.example.com/v1/',
        '/chat/completions',
      ).toString(),
    ).toBe('https://api.example.com/v1/chat/completions');
    expect(() =>
      normalizeAiProviderConfig({ ...baseConfig, apiPath: '//internal/path' }),
    ).toThrow(BadRequestException);
    expect(() =>
      normalizeAiProviderConfig({ ...baseConfig, apiPath: '/%2e%2e/admin' }),
    ).toThrow(BadRequestException);
  });

  it('only permits the controlled API key header names', () => {
    expect(
      normalizeAiProviderConfig({
        ...baseConfig,
        authType: 'api_key_header',
        authHeaderName: 'x-api-key',
      }).authHeaderName,
    ).toBe('x-api-key');
    expect(() =>
      normalizeAiProviderConfig({
        ...baseConfig,
        authType: 'api_key_header',
        authHeaderName: 'authorization',
      }),
    ).toThrow(BadRequestException);
  });
});
