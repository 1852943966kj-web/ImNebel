import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AiProviderHealthLogEntity,
  OperationLogEntity,
} from '../../database/entities';
import { AiProviderStatus } from '../../database/enums/ai-provider.enums';
import { OpenAiCompatibleClientService } from './openai-compatible-client.service';
import { AiProviderService } from './ai-provider.service';
import type {
  AiProviderView,
  CopyAiProviderInput,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from './ai-provider.types';

@Injectable()
export class AiProviderAdminService {
  constructor(
    private readonly providerService: AiProviderService,
    private readonly client: OpenAiCompatibleClientService,
    @InjectRepository(AiProviderHealthLogEntity)
    private readonly healthLogRepository: Repository<AiProviderHealthLogEntity>,
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository: Repository<OperationLogEntity>,
  ) {}

  listProviders() {
    return this.providerService.getProviders();
  }

  getProvider(providerId: string) {
    return this.providerService.getProvider(providerId);
  }

  getOptions() {
    return this.providerService.getCallableOptions();
  }

  async createProvider(input: CreateAiProviderInput, actorId: string) {
    const created = await this.providerService.createProvider(input, actorId);
    await this.writeAudit(actorId, 'create', created, {
      after: auditSnapshot(created),
    });
    return created;
  }

  async updateProvider(
    providerId: string,
    input: UpdateAiProviderInput,
    actorId: string,
  ) {
    const before = await this.providerService.getProvider(providerId);
    const updated = await this.providerService.updateProvider(
      providerId,
      input,
      actorId,
    );
    await this.writeAudit(actorId, 'update', updated, {
      before: auditSnapshot(before),
      after: auditSnapshot(updated),
    });
    return updated;
  }

  async copyProvider(
    providerId: string,
    input: CopyAiProviderInput,
    actorId: string,
  ) {
    const copied = await this.providerService.copyProvider(
      providerId,
      input,
      actorId,
    );
    await this.writeAudit(actorId, 'copy', copied, {
      sourceProviderId: providerId,
      after: auditSnapshot(copied),
    });
    return copied;
  }

  async deleteProvider(providerId: string, actorId: string) {
    const before = await this.providerService.getProvider(providerId);
    const deleted = await this.providerService.deleteProvider(providerId);
    await this.writeAudit(actorId, 'delete', before, {
      before: auditSnapshot(before),
    });
    return deleted;
  }

  async testConnection(providerId: string, actorId: string) {
    const result = await this.client.testConnection(providerId, actorId);
    const provider = await this.providerService.getProvider(providerId);
    await this.writeAudit(
      actorId,
      'test_connection',
      provider,
      {
        provider: auditSnapshot(provider),
        healthy: result.healthy,
        latencyMs: result.latencyMs,
        errorCode: result.errorCode,
        httpStatus: result.httpStatus,
        applied: result.applied,
      },
      result.healthy ? 'success' : 'failed',
    );
    return { ...result, provider };
  }

  async rotateSecret(providerId: string, apiKey: string, actorId: string) {
    const before = await this.providerService.getProvider(providerId);
    const rotated = await this.providerService.rotateSecret(
      providerId,
      apiKey,
      actorId,
    );
    await this.writeAudit(actorId, 'rotate_secret', rotated, {
      fromSecretVersionNo: before.secretVersionNo,
      toSecretVersionNo: rotated.secretVersionNo,
      after: auditSnapshot(rotated),
    });
    return rotated;
  }

  async setStatus(
    providerId: string,
    status: AiProviderStatus,
    actorId: string,
  ) {
    const updated =
      status === AiProviderStatus.ACTIVE
        ? await this.providerService.enableProvider(providerId, actorId)
        : await this.providerService.disableProvider(providerId, actorId);
    await this.writeAudit(
      actorId,
      status === AiProviderStatus.ACTIVE ? 'enable' : 'disable',
      updated,
      {
        after: auditSnapshot(updated),
      },
    );
    return updated;
  }

  async setDefault(providerId: string, actorId: string) {
    const updated = await this.providerService.setDefaultProvider(
      providerId,
      actorId,
    );
    await this.writeAudit(actorId, 'set_default', updated, {
      after: auditSnapshot(updated),
    });
    return updated;
  }

  async getHealthLogs(providerId: string) {
    await this.providerService.getProvider(providerId);
    return this.healthLogRepository.find({
      where: { providerId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 50,
    });
  }

  async getAuditLogs(providerId: string) {
    await this.providerService.getProvider(providerId);
    return this.operationLogRepository.find({
      where: { moduleCode: 'ai-provider', objectId: providerId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 50,
    });
  }

  private async writeAudit(
    actorId: string,
    actionCode: string,
    provider: Pick<AiProviderView, 'id' | 'providerName'>,
    requestSnapshot: Record<string, unknown>,
    resultStatus = 'success',
  ) {
    if (!provider?.id) throw new NotFoundException('AI_PROVIDER_NOT_FOUND');
    await this.operationLogRepository.save(
      this.operationLogRepository.create({
        operatorUserId: actorId,
        moduleCode: 'ai-provider',
        actionCode,
        objectType: 'ai_provider',
        objectId: provider.id,
        objectName: provider.providerName,
        resultStatus,
        requestSnapshot,
      }),
    );
  }
}

function auditSnapshot(provider: AiProviderView): Record<string, unknown> {
  return {
    providerCode: provider.providerCode,
    providerName: provider.providerName,
    providerType: provider.providerType,
    defaultModel: provider.defaultModel,
    status: provider.status,
    healthStatus: provider.healthStatus,
    isDefault: provider.isDefault,
    configRevision: provider.configRevision,
    hasSecret: provider.hasSecret,
    secretVersionNo: provider.secretVersionNo,
  };
}
