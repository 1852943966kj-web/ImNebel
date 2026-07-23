import type { Repository } from 'typeorm';
import {
  AiProviderHealthStatus,
  AiProviderStatus,
  AiProviderType,
  AiProviderAuthType,
} from '../../database/enums/ai-provider.enums';
import { AiProviderAdminService } from './ai-provider-admin.service';
import type { AiProviderView } from './ai-provider.types';

function providerView(overrides: Partial<AiProviderView> = {}): AiProviderView {
  return {
    id: 'provider-1',
    providerCode: 'provider_1',
    providerName: 'Provider 1',
    description: null,
    providerType: AiProviderType.OPENAI_COMPATIBLE,
    baseUrl: 'https://provider.example.com/v1',
    apiPath: '/chat/completions',
    defaultModel: 'model-1',
    authType: AiProviderAuthType.BEARER,
    authHeaderName: null,
    customHeaders: { 'x-tenant-id': 'tenant-1' },
    status: AiProviderStatus.INACTIVE,
    healthStatus: AiProviderHealthStatus.UNTESTED,
    isDefault: false,
    configRevision: '1',
    requestTimeoutMs: 30_000,
    maxResponseBytes: 1024 * 1024,
    requestsPerMinute: 60,
    maxConcurrency: 4,
    temperature: 0.2,
    maxOutputTokens: 8192,
    lastHealthCheckedAt: null,
    lastHealthLatencyMs: null,
    hasSecret: true,
    secretVersionNo: 1,
    ...overrides,
  };
}

function createHarness() {
  const view = providerView();
  const providerService = {
    getProviders: jest.fn(async () => [view]),
    getProvider: jest.fn(async () => view),
    getCallableOptions: jest.fn(async () => []),
    createProvider: jest.fn(async () => view),
    updateProvider: jest.fn(async () => view),
    copyProvider: jest.fn(async () => providerView({ id: 'provider-2' })),
    deleteProvider: jest.fn(async () => ({
      id: view.id,
      providerCode: view.providerCode,
      providerName: view.providerName,
    })),
    rotateSecret: jest.fn(async () =>
      providerView({ configRevision: '2', secretVersionNo: 2 }),
    ),
    enableProvider: jest.fn(async () =>
      providerView({
        status: AiProviderStatus.ACTIVE,
        healthStatus: AiProviderHealthStatus.HEALTHY,
      }),
    ),
    disableProvider: jest.fn(async () => view),
    setDefaultProvider: jest.fn(async () =>
      providerView({
        status: AiProviderStatus.ACTIVE,
        healthStatus: AiProviderHealthStatus.HEALTHY,
        isDefault: true,
      }),
    ),
  };
  const client = {
    testConnection: jest.fn(async () => ({
      healthy: false,
      providerId: view.id,
      latencyMs: 19,
      errorCode: 'AI_PROVIDER_AUTHENTICATION_FAILED',
      httpStatus: 401,
      applied: true,
    })),
  };
  const operationRows: any[] = [];
  const operationRepository = {
    create: jest.fn((value) => ({ ...value })),
    save: jest.fn(async (value) => {
      operationRows.push(value);
      return value;
    }),
    find: jest.fn(async () => operationRows),
  };
  const healthRepository = { find: jest.fn(async () => []) };
  return {
    view,
    providerService,
    client,
    operationRows,
    service: new AiProviderAdminService(
      providerService as never,
      client as never,
      healthRepository as unknown as Repository<any>,
      operationRepository as unknown as Repository<any>,
    ),
  };
}

describe('AiProviderAdminService', () => {
  it('creates a provider and writes only a non-sensitive audit snapshot', async () => {
    const harness = createHarness();
    const apiKey = 'new-provider-secret';
    await harness.service.createProvider(
      {
        providerCode: 'provider_1',
        providerName: 'Provider 1',
        baseUrl: 'https://provider.example.com/v1',
        defaultModel: 'model-1',
        apiKey,
      },
      '1001',
    );

    expect(harness.providerService.createProvider).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey }),
      '1001',
    );
    const serialized = JSON.stringify(harness.operationRows[0]);
    expect(serialized).not.toContain(apiKey);
    expect(serialized).not.toContain('provider.example.com');
    expect(serialized).not.toContain('x-tenant-id');
    expect(harness.operationRows[0]).toMatchObject({
      moduleCode: 'ai-provider',
      actionCode: 'create',
      objectId: 'provider-1',
      resultStatus: 'success',
    });
  });

  it('copies a provider with a new key without writing the key to audit', async () => {
    const harness = createHarness();
    await harness.service.copyProvider(
      'provider-1',
      {
        providerCode: 'provider_copy',
        providerName: 'Provider Copy',
        apiKey: 'copy-only-secret',
      },
      '1002',
    );
    expect(JSON.stringify(harness.operationRows)).not.toContain(
      'copy-only-secret',
    );
    expect(harness.operationRows[0]).toMatchObject({
      actionCode: 'copy',
      objectId: 'provider-2',
      requestSnapshot: { sourceProviderId: 'provider-1' },
    });
  });

  it('records a failed connection test without upstream body or credentials', async () => {
    const harness = createHarness();
    const result = await harness.service.testConnection('provider-1', '1001');
    expect(result).toMatchObject({
      healthy: false,
      errorCode: 'AI_PROVIDER_AUTHENTICATION_FAILED',
      provider: expect.objectContaining({ id: 'provider-1' }),
    });
    expect(harness.operationRows[0]).toMatchObject({
      actionCode: 'test_connection',
      resultStatus: 'failed',
      requestSnapshot: expect.objectContaining({
        healthy: false,
        errorCode: 'AI_PROVIDER_AUTHENTICATION_FAILED',
        httpStatus: 401,
      }),
    });
    expect(JSON.stringify(harness.operationRows[0])).not.toContain(
      'provider-super-secret',
    );
  });
});
