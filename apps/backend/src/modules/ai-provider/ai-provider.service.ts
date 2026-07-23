import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  AiProviderEntity,
  AiProviderHealthLogEntity,
  AiProviderSecretVersionEntity,
  AiProviderUsageLogEntity,
} from '../../database/entities';
import {
  AiProviderHealthStatus,
  AiProviderSecretStatus,
  AiProviderStatus,
} from '../../database/enums/ai-provider.enums';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';
import {
  redactSensitiveText,
  redactSensitiveValues,
} from '../security/secret-protection/secret-protection.types';
import {
  normalizeAiProviderApiKey,
  normalizeAiProviderConfig,
} from './ai-provider.config';
import type {
  AiProviderOption,
  AiProviderHealthResult,
  AiProviderInvocationSnapshot,
  AiProviderUsageInput,
  AiProviderView,
  CopyAiProviderInput,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from './ai-provider.types';

@Injectable()
export class AiProviderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secretProtectionService: SecretProtectionService,
  ) {}

  async getProviders(): Promise<AiProviderView[]> {
    const providers = await this.dataSource
      .getRepository(AiProviderEntity)
      .find({
        order: { isDefault: 'DESC', updatedAt: 'DESC', id: 'DESC' },
      });
    const secretVersionById = await this.loadSecretVersions(
      providers.map((provider) => provider.currentSecretVersionId),
    );
    return providers.map((provider) =>
      this.toView(
        provider,
        provider.currentSecretVersionId
          ? (secretVersionById.get(provider.currentSecretVersionId) ?? null)
          : null,
      ),
    );
  }

  async getProvider(providerId: string): Promise<AiProviderView> {
    const provider = await this.requireProvider(
      this.dataSource.manager,
      providerId,
    );
    const secret = await this.findCurrentSecret(
      this.dataSource.manager,
      provider,
    );
    return this.toView(provider, secret?.versionNo ?? null);
  }

  async getCallableOptions(): Promise<AiProviderOption[]> {
    const providers = await this.dataSource
      .getRepository(AiProviderEntity)
      .find({
        where: {
          status: AiProviderStatus.ACTIVE,
          healthStatus: AiProviderHealthStatus.HEALTHY,
        },
        order: { isDefault: 'DESC', providerName: 'ASC', id: 'ASC' },
      });
    const secretVersionById = await this.loadSecretVersions(
      providers.map((provider) => provider.currentSecretVersionId),
    );
    return providers
      .filter(
        (provider) =>
          provider.currentSecretVersionId &&
          secretVersionById.has(provider.currentSecretVersionId),
      )
      .map((provider) => ({
        id: provider.id,
        providerCode: provider.providerCode,
        providerName: provider.providerName,
        defaultModel: provider.defaultModel,
        isDefault: provider.isDefault,
      }));
  }

  async createProvider(
    input: CreateAiProviderInput,
    actorId: string,
  ): Promise<AiProviderView> {
    const apiKey = normalizeAiProviderApiKey(input.apiKey);
    const config = normalizeAiProviderConfig(input);
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `ai-provider-code:${config.providerCode}`,
      ]);
      const providerRepository = manager.getRepository(AiProviderEntity);
      if (
        await providerRepository.exist({
          where: { providerCode: config.providerCode },
        })
      ) {
        throw new ConflictException('AI_PROVIDER_CODE_ALREADY_EXISTS');
      }
      const provider = await providerRepository.save(
        providerRepository.create({
          ...config,
          status: AiProviderStatus.INACTIVE,
          healthStatus: AiProviderHealthStatus.UNTESTED,
          isDefault: false,
          currentSecretVersionId: null,
          configRevision: '1',
          lastHealthCheckedAt: null,
          lastHealthLatencyMs: null,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
      const secret = await this.createSecretVersion(
        manager,
        provider.id,
        1,
        apiKey,
        actorId,
      );
      provider.currentSecretVersionId = secret.id;
      provider.updatedBy = actorId;
      await providerRepository.save(provider);
      return this.toView(provider, secret.versionNo);
    });
  }

  async updateProvider(
    providerId: string,
    input: UpdateAiProviderInput,
    actorId: string,
  ): Promise<AiProviderView> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      const config = normalizeAiProviderConfig({
        providerCode: provider.providerCode,
        providerName: input.providerName ?? provider.providerName,
        description:
          input.description === undefined
            ? provider.description
            : input.description,
        providerType: provider.providerType,
        baseUrl: input.baseUrl ?? provider.baseUrl,
        apiPath: input.apiPath ?? provider.apiPath,
        defaultModel: input.defaultModel ?? provider.defaultModel,
        authType: input.authType ?? provider.authType,
        authHeaderName:
          input.authType === 'bearer'
            ? null
            : input.authHeaderName === undefined
              ? provider.authHeaderName
              : input.authHeaderName,
        customHeaders: input.customHeaders ?? provider.customHeaders,
        requestTimeoutMs: input.requestTimeoutMs ?? provider.requestTimeoutMs,
        maxResponseBytes: input.maxResponseBytes ?? provider.maxResponseBytes,
        requestsPerMinute:
          input.requestsPerMinute ?? provider.requestsPerMinute,
        maxConcurrency: input.maxConcurrency ?? provider.maxConcurrency,
        temperature: input.temperature ?? provider.temperature,
        maxOutputTokens: input.maxOutputTokens ?? provider.maxOutputTokens,
      });
      const invocationChanged = hasInvocationConfigChanged(provider, config);
      Object.assign(provider, config, { updatedBy: actorId });
      if (invocationChanged) {
        Object.assign(provider, {
          status: AiProviderStatus.INACTIVE,
          healthStatus: AiProviderHealthStatus.UNTESTED,
          isDefault: false,
          configRevision: incrementRevision(provider.configRevision),
          lastHealthCheckedAt: null,
          lastHealthLatencyMs: null,
        });
      }
      await manager.getRepository(AiProviderEntity).save(provider);
      const secret = await this.requireCurrentSecret(manager, provider);
      return this.toView(provider, secret.versionNo);
    });
  }

  async copyProvider(
    sourceProviderId: string,
    input: CopyAiProviderInput,
    actorId: string,
  ): Promise<AiProviderView> {
    const source = await this.requireProvider(
      this.dataSource.manager,
      sourceProviderId,
    );
    return this.createProvider(
      {
        providerCode: input.providerCode,
        providerName: input.providerName,
        description:
          input.description === undefined
            ? source.description
            : input.description,
        providerType: source.providerType,
        baseUrl: source.baseUrl,
        apiPath: source.apiPath,
        defaultModel: source.defaultModel,
        authType: source.authType,
        authHeaderName: source.authHeaderName,
        customHeaders: { ...source.customHeaders },
        apiKey: input.apiKey,
        requestTimeoutMs: source.requestTimeoutMs,
        maxResponseBytes: source.maxResponseBytes,
        requestsPerMinute: source.requestsPerMinute,
        maxConcurrency: source.maxConcurrency,
        temperature: source.temperature,
        maxOutputTokens: source.maxOutputTokens,
      },
      actorId,
    );
  }

  async deleteProvider(
    providerId: string,
  ): Promise<{ id: string; providerCode: string; providerName: string }> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      if (provider.status === AiProviderStatus.ACTIVE || provider.isDefault) {
        throw new ConflictException('AI_PROVIDER_MUST_BE_INACTIVE_TO_DELETE');
      }
      await manager.getRepository(AiProviderEntity).delete({ id: providerId });
      return {
        id: provider.id,
        providerCode: provider.providerCode,
        providerName: provider.providerName,
      };
    });
  }

  async rotateSecret(
    providerId: string,
    rawApiKey: string,
    actorId: string,
  ): Promise<AiProviderView> {
    const apiKey = normalizeAiProviderApiKey(rawApiKey);
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      const secretRepository = manager.getRepository(
        AiProviderSecretVersionEntity,
      );
      const latest = await secretRepository.findOne({
        where: { providerId },
        order: { versionNo: 'DESC' },
      });
      const nextVersionNo = (latest?.versionNo ?? 0) + 1;
      const protectedPayload = await this.protectApiKey(
        providerId,
        nextVersionNo,
        apiKey,
      );
      const current = provider.currentSecretVersionId
        ? await secretRepository.findOne({
            where: {
              id: provider.currentSecretVersionId,
              providerId,
              status: AiProviderSecretStatus.ACTIVE,
            },
          })
        : null;
      const now = new Date();
      if (current) {
        current.status = AiProviderSecretStatus.RETIRED;
        current.retiredAt = now;
        await secretRepository.save(current);
      }
      const next = await secretRepository.save(
        secretRepository.create({
          providerId,
          versionNo: nextVersionNo,
          secretPayload: protectedPayload,
          status: AiProviderSecretStatus.ACTIVE,
          createdBy: actorId,
          activatedAt: now,
          retiredAt: null,
        }),
      );
      Object.assign(provider, {
        currentSecretVersionId: next.id,
        configRevision: incrementRevision(provider.configRevision),
        status: AiProviderStatus.INACTIVE,
        healthStatus: AiProviderHealthStatus.UNTESTED,
        isDefault: false,
        lastHealthCheckedAt: null,
        lastHealthLatencyMs: null,
        updatedBy: actorId,
      });
      await manager.getRepository(AiProviderEntity).save(provider);
      return this.toView(provider, next.versionNo);
    });
  }

  async enableProvider(
    providerId: string,
    actorId: string,
  ): Promise<AiProviderView> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      if (provider.healthStatus !== AiProviderHealthStatus.HEALTHY) {
        throw new ConflictException('AI_PROVIDER_HEALTH_CHECK_REQUIRED');
      }
      const secret = await this.requireCurrentSecret(manager, provider);
      provider.status = AiProviderStatus.ACTIVE;
      provider.updatedBy = actorId;
      await manager.getRepository(AiProviderEntity).save(provider);
      return this.toView(provider, secret.versionNo);
    });
  }

  async disableProvider(
    providerId: string,
    actorId: string,
  ): Promise<AiProviderView> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      provider.status = AiProviderStatus.INACTIVE;
      provider.isDefault = false;
      provider.updatedBy = actorId;
      await manager.getRepository(AiProviderEntity).save(provider);
      const secret = await this.findCurrentSecret(manager, provider);
      return this.toView(provider, secret?.versionNo ?? null);
    });
  }

  async setDefaultProvider(
    providerId: string,
    actorId: string,
  ): Promise<AiProviderView> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        'ai-provider:default',
      ]);
      await this.lockProvider(manager, providerId);
      const provider = await this.requireProvider(manager, providerId);
      if (
        provider.status !== AiProviderStatus.ACTIVE ||
        provider.healthStatus !== AiProviderHealthStatus.HEALTHY
      ) {
        throw new ConflictException('AI_PROVIDER_NOT_CALLABLE');
      }
      const secret = await this.requireCurrentSecret(manager, provider);
      const repository = manager.getRepository(AiProviderEntity);
      await repository.update({ isDefault: true }, { isDefault: false });
      provider.isDefault = true;
      provider.updatedBy = actorId;
      await repository.save(provider);
      return this.toView(provider, secret.versionNo);
    });
  }

  async resolveForHealthCheck(
    providerId: string,
  ): Promise<AiProviderInvocationSnapshot> {
    const provider = await this.requireProvider(
      this.dataSource.manager,
      providerId,
    );
    return this.resolveSnapshot(this.dataSource.manager, provider, false);
  }

  async resolveForInvocation(
    providerId?: string,
  ): Promise<AiProviderInvocationSnapshot> {
    const repository = this.dataSource.getRepository(AiProviderEntity);
    const provider = await repository.findOne({
      where: providerId ? { id: providerId } : { isDefault: true },
    });
    if (!provider) {
      throw new NotFoundException(
        providerId ? 'AI_PROVIDER_NOT_FOUND' : 'AI_PROVIDER_DEFAULT_NOT_FOUND',
      );
    }
    if (
      provider.status !== AiProviderStatus.ACTIVE ||
      provider.healthStatus !== AiProviderHealthStatus.HEALTHY
    ) {
      throw new ConflictException('AI_PROVIDER_NOT_CALLABLE');
    }
    return this.resolveSnapshot(this.dataSource.manager, provider, true);
  }

  async recordHealthResult(
    snapshot: AiProviderInvocationSnapshot,
    result: AiProviderHealthResult,
  ): Promise<{ applied: boolean }> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockProvider(manager, snapshot.providerId);
      const provider = await this.requireProvider(manager, snapshot.providerId);
      const healthStatus = result.healthy
        ? AiProviderHealthStatus.HEALTHY
        : AiProviderHealthStatus.UNHEALTHY;
      const diagnostic = sanitizeHealthDiagnostic(result.diagnostic);
      await manager.getRepository(AiProviderHealthLogEntity).save(
        manager.getRepository(AiProviderHealthLogEntity).create({
          providerId: snapshot.providerId,
          secretVersionId: snapshot.secretVersionId,
          configRevision: snapshot.configRevision,
          healthStatus,
          errorCode: normalizeLogCode(result.errorCode),
          httpStatus: normalizeOptionalStatus(result.httpStatus),
          latencyMs: normalizeNonNegativeInteger(result.latencyMs),
          diagnosticJson: diagnostic,
          checkedBy: result.checkedBy ?? null,
          createdAt: new Date(),
        }),
      );
      if (
        provider.configRevision !== snapshot.configRevision ||
        provider.currentSecretVersionId !== snapshot.secretVersionId
      ) {
        return { applied: false };
      }
      provider.healthStatus = healthStatus;
      provider.lastHealthCheckedAt = new Date();
      provider.lastHealthLatencyMs = normalizeNonNegativeInteger(
        result.latencyMs,
      );
      if (!result.healthy) {
        provider.status = AiProviderStatus.INACTIVE;
        provider.isDefault = false;
      }
      await manager.getRepository(AiProviderEntity).save(provider);
      return { applied: true };
    });
  }

  async recordUsage(input: AiProviderUsageInput): Promise<void> {
    const repository = this.dataSource.getRepository(AiProviderUsageLogEntity);
    await repository.save(
      repository.create({
        providerId: input.providerId,
        secretVersionId: input.secretVersionId,
        configRevision: input.configRevision,
        requestId: normalizeLogText(input.requestId, 64, 'request'),
        operation: normalizeLogText(input.operation, 32, 'operation'),
        modelName: normalizeLogText(input.modelName, 128, 'model'),
        requestStatus: input.requestStatus,
        httpStatus: normalizeOptionalStatus(input.httpStatus),
        errorCode: normalizeLogCode(input.errorCode),
        promptTokens: normalizeNonNegativeInteger(input.promptTokens ?? 0),
        completionTokens: normalizeNonNegativeInteger(
          input.completionTokens ?? 0,
        ),
        totalTokens: normalizeNonNegativeInteger(input.totalTokens ?? 0),
        latencyMs: normalizeNonNegativeInteger(input.latencyMs),
        actorId: input.actorId ?? null,
        createdAt: new Date(),
      }),
    );
  }

  private async resolveSnapshot(
    manager: EntityManager,
    provider: AiProviderEntity,
    requireCallable: boolean,
  ): Promise<AiProviderInvocationSnapshot> {
    if (
      requireCallable &&
      (provider.status !== AiProviderStatus.ACTIVE ||
        provider.healthStatus !== AiProviderHealthStatus.HEALTHY)
    ) {
      throw new ConflictException('AI_PROVIDER_NOT_CALLABLE');
    }
    const secret = await this.requireCurrentSecret(manager, provider);
    const revealed = await this.secretProtectionService.revealSensitiveValues(
      secret.secretPayload,
      { scope: secretScope(provider.id, secret.versionNo) },
    );
    const apiKey = (revealed as { apiKey?: unknown }).apiKey;
    if (typeof apiKey !== 'string' || !apiKey) {
      throw new ConflictException('AI_PROVIDER_SECRET_INVALID');
    }
    return {
      providerId: provider.id,
      providerCode: provider.providerCode,
      providerName: provider.providerName,
      providerType: provider.providerType,
      baseUrl: provider.baseUrl,
      apiPath: provider.apiPath,
      defaultModel: provider.defaultModel,
      authType: provider.authType,
      authHeaderName: provider.authHeaderName,
      customHeaders: { ...provider.customHeaders },
      requestTimeoutMs: provider.requestTimeoutMs,
      maxResponseBytes: provider.maxResponseBytes,
      requestsPerMinute: provider.requestsPerMinute,
      maxConcurrency: provider.maxConcurrency,
      temperature: provider.temperature,
      maxOutputTokens: provider.maxOutputTokens,
      configRevision: provider.configRevision,
      secretVersionId: secret.id,
      secretVersionNo: secret.versionNo,
      apiKey,
    };
  }

  private async createSecretVersion(
    manager: EntityManager,
    providerId: string,
    versionNo: number,
    apiKey: string,
    actorId: string,
  ) {
    const secretRepository = manager.getRepository(
      AiProviderSecretVersionEntity,
    );
    return secretRepository.save(
      secretRepository.create({
        providerId,
        versionNo,
        secretPayload: await this.protectApiKey(providerId, versionNo, apiKey),
        status: AiProviderSecretStatus.ACTIVE,
        createdBy: actorId,
        activatedAt: new Date(),
        retiredAt: null,
      }),
    );
  }

  private protectApiKey(providerId: string, versionNo: number, apiKey: string) {
    return this.secretProtectionService.protectSensitiveValues(
      { apiKey },
      { scope: secretScope(providerId, versionNo) },
    );
  }

  private async requireProvider(manager: EntityManager, providerId: string) {
    const provider = await manager.getRepository(AiProviderEntity).findOne({
      where: { id: providerId },
    });
    if (!provider) throw new NotFoundException('AI_PROVIDER_NOT_FOUND');
    return provider;
  }

  private async findCurrentSecret(
    manager: EntityManager,
    provider: AiProviderEntity,
  ) {
    if (!provider.currentSecretVersionId) return null;
    return manager.getRepository(AiProviderSecretVersionEntity).findOne({
      where: {
        id: provider.currentSecretVersionId,
        providerId: provider.id,
        status: AiProviderSecretStatus.ACTIVE,
      },
    });
  }

  private async requireCurrentSecret(
    manager: EntityManager,
    provider: AiProviderEntity,
  ) {
    const secret = await this.findCurrentSecret(manager, provider);
    if (!secret)
      throw new ConflictException('AI_PROVIDER_ACTIVE_SECRET_REQUIRED');
    return secret;
  }

  private async loadSecretVersions(
    rawSecretIds: Array<string | null>,
  ): Promise<Map<string, number>> {
    const secretIds = [...new Set(rawSecretIds.filter(Boolean))] as string[];
    if (!secretIds.length) return new Map();
    const secrets = await this.dataSource
      .getRepository(AiProviderSecretVersionEntity)
      .createQueryBuilder('secret')
      .select(['secret.id', 'secret.versionNo'])
      .where('secret.id IN (:...secretIds)', { secretIds })
      .andWhere('secret.status = :status', {
        status: AiProviderSecretStatus.ACTIVE,
      })
      .getMany();
    return new Map(secrets.map((secret) => [secret.id, secret.versionNo]));
  }

  private lockProvider(manager: EntityManager, providerId: string) {
    return manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `ai-provider:${providerId}`,
    ]);
  }

  private toView(
    provider: AiProviderEntity,
    secretVersionNo: number | null,
  ): AiProviderView {
    return {
      id: provider.id,
      providerCode: provider.providerCode,
      providerName: provider.providerName,
      description: provider.description,
      providerType: provider.providerType,
      baseUrl: provider.baseUrl,
      apiPath: provider.apiPath,
      defaultModel: provider.defaultModel,
      authType: provider.authType,
      authHeaderName: provider.authHeaderName,
      customHeaders: { ...provider.customHeaders },
      status: provider.status,
      healthStatus: provider.healthStatus,
      isDefault: provider.isDefault,
      configRevision: provider.configRevision,
      requestTimeoutMs: provider.requestTimeoutMs,
      maxResponseBytes: provider.maxResponseBytes,
      requestsPerMinute: provider.requestsPerMinute,
      maxConcurrency: provider.maxConcurrency,
      temperature: provider.temperature,
      maxOutputTokens: provider.maxOutputTokens,
      lastHealthCheckedAt: provider.lastHealthCheckedAt,
      lastHealthLatencyMs: provider.lastHealthLatencyMs,
      hasSecret: secretVersionNo !== null,
      secretVersionNo,
      ...(provider.createdAt ? { createdAt: provider.createdAt } : {}),
      ...(provider.updatedAt ? { updatedAt: provider.updatedAt } : {}),
    };
  }
}

function hasInvocationConfigChanged(
  provider: AiProviderEntity,
  config: ReturnType<typeof normalizeAiProviderConfig>,
): boolean {
  return (
    provider.providerType !== config.providerType ||
    provider.baseUrl !== config.baseUrl ||
    provider.apiPath !== config.apiPath ||
    provider.defaultModel !== config.defaultModel ||
    provider.authType !== config.authType ||
    provider.authHeaderName !== config.authHeaderName ||
    stableObject(provider.customHeaders) !==
      stableObject(config.customHeaders) ||
    provider.requestTimeoutMs !== config.requestTimeoutMs ||
    provider.maxResponseBytes !== config.maxResponseBytes ||
    provider.requestsPerMinute !== config.requestsPerMinute ||
    provider.maxConcurrency !== config.maxConcurrency ||
    provider.temperature !== config.temperature ||
    provider.maxOutputTokens !== config.maxOutputTokens
  );
}

function stableObject(value: Record<string, string>): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(value).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    ),
  );
}

function secretScope(providerId: string, versionNo: number): string {
  return `ai-provider:${providerId}:secret-version:${versionNo}`;
}

function incrementRevision(value: string): string {
  return (BigInt(value) + 1n).toString();
}

function normalizeNonNegativeInteger(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.trunc(number) : 0;
}

function normalizeOptionalStatus(value: unknown): number | null {
  const status = Number(value);
  return Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : null;
}

function normalizeLogCode(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return redactSensitiveText(value).trim().slice(0, 64);
}

function normalizeLogText(
  value: unknown,
  maxLength: number,
  fallback: string,
): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return redactSensitiveText(value).trim().slice(0, maxLength);
}

function sanitizeHealthDiagnostic(
  value: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!value) return {};
  const diagnostic: Record<string, unknown> = {};
  if (typeof value.category === 'string') {
    diagnostic.category = redactSensitiveText(value.category)
      .trim()
      .slice(0, 32);
  }
  if (typeof value.retryable === 'boolean') {
    diagnostic.retryable = value.retryable;
  }
  if (value.retryAfterMs !== undefined && value.retryAfterMs !== null) {
    diagnostic.retryAfterMs = normalizeNonNegativeInteger(value.retryAfterMs);
  }
  return redactSensitiveValues(diagnostic);
}
