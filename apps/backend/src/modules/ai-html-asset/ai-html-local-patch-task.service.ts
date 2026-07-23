import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AI_HTML_LOCAL_PATCH_MAX_PROMPT_LENGTH,
  AI_HTML_LOCAL_PATCH_TEMPLATE_VERSION,
  stableStringify,
  validateAiHtmlLocalPatchProposalDescriptor,
  type AiHtmlLocalPatchContextDescriptor,
  type AiHtmlLocalPatchProposalDescriptor,
} from '@sanqingqi/schemas';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  AiHtmlAssetEntity,
  AiHtmlLocalPatchTaskEntity,
} from '../../database/entities';
import { AiHtmlLocalPatchTaskStatus } from '../../database/enums/ai-html-asset.enums';
import {
  AiProviderClientError,
  toAiProviderClientError,
} from '../ai-provider/ai-provider-client.error';
import { AiProviderService } from '../ai-provider/ai-provider.service';
import {
  OpenAiCompatibleClientService,
  type OpenAiCompletionResult,
} from '../ai-provider/openai-compatible-client.service';
import { AiHtmlEditSessionService } from './ai-html-edit-session.service';
import {
  AiHtmlLocalPatchContextError,
  buildAiHtmlLocalPatchContext,
} from './ai-html-local-patch-context';
import {
  AiHtmlLocalPatchOutputError,
  parseAiHtmlLocalPatchOutput,
} from './ai-html-local-patch-output';
import { buildAiHtmlLocalPatchMessages } from './ai-html-local-patch-prompt';
import type { CreateAiHtmlLocalPatchTaskDto } from './dto/ai-html-local-patch.dto';

const MAX_CONCURRENT_PATCH_TASKS = 2;
const DEFAULT_TIMEOUT_MS = 120_000;
const TERMINAL_STATUSES = new Set<AiHtmlLocalPatchTaskStatus>([
  AiHtmlLocalPatchTaskStatus.SUCCEEDED,
  AiHtmlLocalPatchTaskStatus.FAILED,
  AiHtmlLocalPatchTaskStatus.CANCELLED,
]);

type TransientPayload = {
  prompt: string;
  context: AiHtmlLocalPatchContextDescriptor;
};

type ActiveExecution = {
  controller: AbortController;
  abortReason: 'cancel' | 'timeout' | 'shutdown' | null;
};

type TaskErrorDescriptor = {
  code: string;
  category: string;
  retryable: boolean;
};

@Injectable()
export class AiHtmlLocalPatchTaskService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AiHtmlLocalPatchTaskService.name);
  private readonly transientPayloads = new Map<string, TransientPayload>();
  private readonly queuedTaskIds: string[] = [];
  private readonly activeExecutions = new Map<string, ActiveExecution>();
  private activeCount = 0;
  private drainScheduled = false;
  private shuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly editSessionService: AiHtmlEditSessionService,
    private readonly providerService: AiProviderService,
    private readonly providerClient: OpenAiCompatibleClientService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.failInterruptedTasks();
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    this.activeExecutions.forEach((execution) => {
      execution.abortReason = 'shutdown';
      execution.controller.abort();
    });
    this.transientPayloads.clear();
    this.queuedTaskIds.length = 0;
  }

  async createTask(
    assetId: string,
    input: CreateAiHtmlLocalPatchTaskDto,
    actorId: string,
  ) {
    if (this.shuttingDown) {
      throw new ConflictException('AI_HTML_LOCAL_PATCH_SERVICE_SHUTTING_DOWN');
    }
    const prompt = normalizePrompt(input.prompt);
    const timeoutMs = normalizeTimeout(input.totalTimeoutMs);
    const session = await this.editSessionService.describe(assetId, actorId);
    assertCurrentSource(session, input);
    let context: AiHtmlLocalPatchContextDescriptor;
    try {
      context = buildAiHtmlLocalPatchContext(
        session,
        input.blockId,
        input.nodeId ?? null,
      );
    } catch (error) {
      if (error instanceof AiHtmlLocalPatchContextError) {
        throw new BadRequestException(error.code);
      }
      throw error;
    }
    const provider = await this.providerService.resolveForInvocation(
      input.providerId,
    );
    const repository = this.dataSource.getRepository(
      AiHtmlLocalPatchTaskEntity,
    );
    const task = await repository.save(
      repository.create({
        assetId: session.asset.assetId,
        assetVersionId: session.asset.assetVersionId,
        providerId: provider.providerId,
        providerConfigRevision: provider.configRevision,
        modelName: provider.defaultModel,
        blockId: context.source.blockId,
        nodeId: context.source.nodeId,
        bundleFingerprint: context.source.bundleFingerprint,
        editIndexFingerprint: context.source.editIndexFingerprint,
        contextFingerprint: context.contextFingerprint,
        contextByteLength: Buffer.byteLength(stableStringify(context), 'utf8'),
        promptFingerprint: fingerprint(prompt),
        promptLength: prompt.length,
        templateVersion: AI_HTML_LOCAL_PATCH_TEMPLATE_VERSION,
        status: AiHtmlLocalPatchTaskStatus.QUEUED,
        progressPercent: 0,
        totalTimeoutMs: timeoutMs,
        cancelRequestedAt: null,
        startedAt: null,
        finishedAt: null,
        errorCode: null,
        errorCategory: null,
        errorRetryable: null,
        providerRequestId: null,
        finishReason: null,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        providerLatencyMs: null,
        totalLatencyMs: null,
        patchProposal: null,
        patchFingerprint: null,
        createdBy: actorId,
      }),
    );
    this.transientPayloads.set(task.id, { prompt, context });
    this.queuedTaskIds.push(task.id);
    this.scheduleDrain();
    return toTaskView(task);
  }

  async getTask(assetId: string, taskId: string, actorId: string) {
    return toTaskView(await this.requireOwnedTask(assetId, taskId, actorId));
  }

  async cancelTask(assetId: string, taskId: string, actorId: string) {
    assetId = normalizePositiveId(assetId, 'AI_HTML_ASSET_ID_INVALID');
    taskId = normalizePositiveId(taskId, 'AI_HTML_LOCAL_PATCH_TASK_ID_INVALID');
    const result = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId, assetId, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task) {
        throw new NotFoundException('AI_HTML_LOCAL_PATCH_TASK_NOT_FOUND');
      }
      if (task.status === AiHtmlLocalPatchTaskStatus.CANCELLED) {
        return { task, abort: false };
      }
      if (TERMINAL_STATUSES.has(task.status)) {
        throw new ConflictException(
          'AI_HTML_LOCAL_PATCH_TASK_ALREADY_TERMINAL',
        );
      }
      const now = new Date();
      task.cancelRequestedAt = now;
      if (task.status === AiHtmlLocalPatchTaskStatus.QUEUED) {
        task.status = AiHtmlLocalPatchTaskStatus.CANCELLED;
        task.finishedAt = now;
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await repository.save(task);
        return { task, abort: false };
      }
      await repository.save(task);
      return { task, abort: true };
    });
    this.transientPayloads.delete(taskId);
    if (result.abort) {
      const execution = this.activeExecutions.get(taskId);
      if (execution) {
        execution.abortReason = 'cancel';
        execution.controller.abort();
      }
    }
    return toTaskView(result.task);
  }

  private scheduleDrain(): void {
    if (this.drainScheduled || this.shuttingDown) return;
    this.drainScheduled = true;
    setImmediate(() => {
      this.drainScheduled = false;
      this.drainQueue();
    });
  }

  private drainQueue(): void {
    while (
      !this.shuttingDown &&
      this.activeCount < MAX_CONCURRENT_PATCH_TASKS &&
      this.queuedTaskIds.length > 0
    ) {
      const taskId = this.queuedTaskIds.shift()!;
      if (!this.transientPayloads.has(taskId)) continue;
      this.activeCount += 1;
      void this.executeTaskSafely(taskId);
    }
  }

  private async executeTaskSafely(taskId: string): Promise<void> {
    try {
      await this.executeTask(taskId);
    } catch {
      this.logger.error(
        `AI HTML local patch task ${taskId} failed unexpectedly`,
      );
      await this.failTask(taskId, {
        code: 'AI_HTML_LOCAL_PATCH_INTERNAL_ERROR',
        category: 'execution',
        retryable: true,
      });
    } finally {
      this.activeCount -= 1;
      this.transientPayloads.delete(taskId);
      this.scheduleDrain();
    }
  }

  private async executeTask(taskId: string): Promise<void> {
    const payload = this.transientPayloads.get(taskId);
    if (!payload) {
      await this.failTask(taskId, {
        code: 'AI_HTML_LOCAL_PATCH_TRANSIENT_INPUT_MISSING',
        category: 'execution',
        retryable: true,
      });
      return;
    }
    const execution: ActiveExecution = {
      controller: new AbortController(),
      abortReason: null,
    };
    this.activeExecutions.set(taskId, execution);
    let timer: NodeJS.Timeout | undefined;
    try {
      const task = await this.beginTask(taskId);
      if (!task) return;
      const remainingMs =
        task.createdAt.getTime() + task.totalTimeoutMs - Date.now();
      if (remainingMs <= 0) {
        await this.failTask(taskId, timeoutError());
        return;
      }
      timer = setTimeout(() => {
        execution.abortReason = 'timeout';
        execution.controller.abort();
      }, remainingMs);
      let completion: OpenAiCompletionResult;
      try {
        completion = await this.providerClient.complete({
          providerId: task.providerId,
          expectedConfigRevision: task.providerConfigRevision,
          actorId: task.createdBy,
          operation: 'html_local_patch',
          signal: execution.controller.signal,
          timeoutMs: remainingMs,
          messages: buildAiHtmlLocalPatchMessages(
            payload.prompt,
            payload.context,
          ),
        });
      } catch (error) {
        if (execution.controller.signal.aborted) {
          await this.finishAborted(taskId, execution.abortReason);
        } else {
          await this.failTask(taskId, describeError(error));
        }
        return;
      }
      if (execution.controller.signal.aborted) {
        await this.finishAborted(taskId, execution.abortReason);
        return;
      }
      let proposal: AiHtmlLocalPatchProposalDescriptor;
      try {
        proposal = parseAiHtmlLocalPatchOutput(
          completion.content,
          payload.context,
        );
      } catch (error) {
        await this.failTask(taskId, describeError(error), completion);
        return;
      }
      try {
        await this.assertSourceStillCurrent(task);
      } catch (error) {
        await this.failTask(taskId, describeError(error), completion);
        return;
      }
      await this.finishSucceeded(taskId, proposal, completion);
    } finally {
      if (timer) clearTimeout(timer);
      this.activeExecutions.delete(taskId);
    }
  }

  private async beginTask(
    taskId: string,
  ): Promise<AiHtmlLocalPatchTaskEntity | null> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return null;
      if (task.cancelRequestedAt) {
        task.status = AiHtmlLocalPatchTaskStatus.CANCELLED;
        task.finishedAt = new Date();
        task.totalLatencyMs = elapsedSince(task.createdAt);
        return repository.save(task).then(() => null);
      }
      task.status = AiHtmlLocalPatchTaskStatus.RUNNING;
      task.progressPercent = 35;
      task.startedAt = new Date();
      return repository.save(task);
    });
  }

  private async assertSourceStillCurrent(
    task: AiHtmlLocalPatchTaskEntity,
  ): Promise<void> {
    const session = await this.editSessionService.describe(
      task.assetId,
      task.createdBy,
    );
    if (
      !session.asset.isCurrentVersion ||
      session.asset.assetVersionId !== task.assetVersionId ||
      session.asset.bundleFingerprint !== task.bundleFingerprint ||
      session.indexFingerprint !== task.editIndexFingerprint
    ) {
      throw new SourceChangedError();
    }
  }

  private async finishSucceeded(
    taskId: string,
    proposal: NonNullable<AiHtmlLocalPatchTaskEntity['patchProposal']>,
    completion: OpenAiCompletionResult,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const taskRepository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
      const task = await taskRepository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return;
      if (task.cancelRequestedAt) {
        task.status = AiHtmlLocalPatchTaskStatus.CANCELLED;
        task.finishedAt = new Date();
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await taskRepository.save(task);
        return;
      }
      const asset = await manager.getRepository(AiHtmlAssetEntity).findOne({
        where: { id: task.assetId, createdBy: task.createdBy },
        lock: { mode: 'pessimistic_read' },
      });
      if (!asset || asset.currentVersionId !== task.assetVersionId) {
        applyFailure(task, sourceChangedError());
        await taskRepository.save(task);
        return;
      }
      const validation = validateAiHtmlLocalPatchProposalDescriptor(proposal);
      if (
        !validation.ok ||
        validation.value.source.assetVersionId !== task.assetVersionId ||
        validation.value.source.editIndexFingerprint !==
          task.editIndexFingerprint ||
        validation.value.source.contextFingerprint !== task.contextFingerprint
      ) {
        applyFailure(task, sourceChangedError());
        await taskRepository.save(task);
        return;
      }
      task.status = AiHtmlLocalPatchTaskStatus.SUCCEEDED;
      task.progressPercent = 100;
      task.finishedAt = new Date();
      task.errorCode = null;
      task.errorCategory = null;
      task.errorRetryable = null;
      task.providerRequestId = completion.requestId;
      task.finishReason = completion.finishReason;
      task.promptTokens = completion.usage.promptTokens;
      task.completionTokens = completion.usage.completionTokens;
      task.totalTokens = completion.usage.totalTokens;
      task.providerLatencyMs = completion.latencyMs;
      task.totalLatencyMs = elapsedSince(task.createdAt);
      task.patchProposal = validation.value;
      task.patchFingerprint = validation.value.patchFingerprint;
      await taskRepository.save(task);
    });
  }

  private async finishAborted(
    taskId: string,
    reason: ActiveExecution['abortReason'],
  ): Promise<void> {
    if (reason === 'cancel' || reason === 'shutdown') {
      await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
        const task = await repository.findOne({
          where: { id: taskId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!task || TERMINAL_STATUSES.has(task.status)) return;
        task.status = AiHtmlLocalPatchTaskStatus.CANCELLED;
        task.cancelRequestedAt ??= new Date();
        task.finishedAt = new Date();
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await repository.save(task);
      });
      return;
    }
    await this.failTask(taskId, timeoutError());
  }

  private async failTask(
    taskId: string,
    error: TaskErrorDescriptor,
    completion?: OpenAiCompletionResult,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return;
      applyFailure(task, error);
      if (completion) {
        task.providerRequestId = completion.requestId;
        task.finishReason = completion.finishReason;
        task.promptTokens = completion.usage.promptTokens;
        task.completionTokens = completion.usage.completionTokens;
        task.totalTokens = completion.usage.totalTokens;
        task.providerLatencyMs = completion.latencyMs;
      }
      await repository.save(task);
    });
  }

  private async failInterruptedTasks(): Promise<void> {
    const repository = this.dataSource.getRepository(
      AiHtmlLocalPatchTaskEntity,
    );
    const tasks = await repository.find({
      where: [
        { status: AiHtmlLocalPatchTaskStatus.QUEUED },
        { status: AiHtmlLocalPatchTaskStatus.RUNNING },
      ],
    });
    if (!tasks.length) return;
    tasks.forEach((task) =>
      applyFailure(task, {
        code: 'AI_HTML_LOCAL_PATCH_EXECUTION_INTERRUPTED',
        category: 'execution',
        retryable: true,
      }),
    );
    await repository.save(tasks);
  }

  private async requireOwnedTask(
    assetIdInput: string,
    taskIdInput: string,
    actorId: string,
  ): Promise<AiHtmlLocalPatchTaskEntity> {
    const assetId = normalizePositiveId(
      assetIdInput,
      'AI_HTML_ASSET_ID_INVALID',
    );
    const taskId = normalizePositiveId(
      taskIdInput,
      'AI_HTML_LOCAL_PATCH_TASK_ID_INVALID',
    );
    const task = await this.dataSource
      .getRepository(AiHtmlLocalPatchTaskEntity)
      .findOne({ where: { id: taskId, assetId, createdBy: actorId } });
    if (!task) {
      throw new NotFoundException('AI_HTML_LOCAL_PATCH_TASK_NOT_FOUND');
    }
    return task;
  }
}

class SourceChangedError extends Error {
  readonly code = 'AI_HTML_LOCAL_PATCH_SOURCE_CHANGED';
  readonly category = 'conflict';
  readonly retryable = false;
}

function assertCurrentSource(
  session: Awaited<ReturnType<AiHtmlEditSessionService['describe']>>,
  input: CreateAiHtmlLocalPatchTaskDto,
): void {
  if (!session.asset.isCurrentVersion) {
    throw new ConflictException('AI_HTML_LOCAL_PATCH_CURRENT_VERSION_REQUIRED');
  }
  if (
    session.asset.assetVersionId !== input.assetVersionId ||
    session.asset.bundleFingerprint !== input.bundleFingerprint ||
    session.indexFingerprint !== input.editIndexFingerprint
  ) {
    throw new ConflictException('AI_HTML_LOCAL_PATCH_SOURCE_CHANGED');
  }
}

function toTaskView(task: AiHtmlLocalPatchTaskEntity) {
  return {
    schemaVersion: 1,
    taskType: 'local_patch',
    id: task.id,
    status: task.status,
    progressPercent: task.progressPercent,
    totalTimeoutMs: task.totalTimeoutMs,
    source: {
      assetId: task.assetId,
      assetVersionId: task.assetVersionId,
      bundleFingerprint: task.bundleFingerprint,
      editIndexFingerprint: task.editIndexFingerprint,
      blockId: task.blockId,
      nodeId: task.nodeId,
      contextFingerprint: task.contextFingerprint,
      contextByteLength: task.contextByteLength,
    },
    provider: {
      id: task.providerId,
      model: task.modelName,
      configRevision: task.providerConfigRevision,
      requestId: task.providerRequestId,
      finishReason: task.finishReason,
    },
    prompt: {
      fingerprint: task.promptFingerprint,
      length: task.promptLength,
      templateVersion: task.templateVersion,
    },
    usage: {
      promptTokens: task.promptTokens,
      completionTokens: task.completionTokens,
      totalTokens: task.totalTokens,
      providerLatencyMs: task.providerLatencyMs,
      totalLatencyMs: task.totalLatencyMs,
    },
    error:
      task.errorCode === null
        ? null
        : {
            code: task.errorCode,
            category: task.errorCategory,
            retryable: task.errorRetryable,
          },
    proposal:
      task.status === AiHtmlLocalPatchTaskStatus.SUCCEEDED
        ? task.patchProposal
        : null,
    patchFingerprint: task.patchFingerprint,
    cancelRequestedAt: task.cancelRequestedAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    createdAt: task.createdAt,
  };
}

function describeError(error: unknown): TaskErrorDescriptor {
  if (error instanceof AiHtmlLocalPatchOutputError) {
    return {
      code: error.code,
      category: error.category,
      retryable: error.retryable,
    };
  }
  if (error instanceof SourceChangedError) return sourceChangedError();
  if (error instanceof HttpException) {
    return {
      code: normalizeHttpExceptionCode(error),
      category: 'configuration',
      retryable: false,
    };
  }
  const providerError =
    error instanceof AiProviderClientError
      ? error
      : toAiProviderClientError(error);
  return {
    code: providerError.code,
    category: providerError.category,
    retryable: providerError.retryable,
  };
}

function normalizeHttpExceptionCode(error: HttpException): string {
  const response = error.getResponse();
  const message =
    typeof response === 'string'
      ? response
      : response && typeof response === 'object'
        ? (response as { message?: unknown }).message
        : null;
  const code = typeof message === 'string' ? message : '';
  return /^[A-Z][A-Z0-9_]{0,95}$/.test(code)
    ? code
    : 'AI_HTML_LOCAL_PATCH_PROVIDER_UNAVAILABLE';
}

function applyFailure(
  task: AiHtmlLocalPatchTaskEntity,
  error: TaskErrorDescriptor,
): void {
  task.status = AiHtmlLocalPatchTaskStatus.FAILED;
  task.finishedAt = new Date();
  task.errorCode = error.code;
  task.errorCategory = error.category;
  task.errorRetryable = error.retryable;
  task.totalLatencyMs = elapsedSince(task.createdAt);
  task.patchProposal = null;
  task.patchFingerprint = null;
}

function timeoutError(): TaskErrorDescriptor {
  return {
    code: 'AI_HTML_LOCAL_PATCH_TOTAL_TIMEOUT',
    category: 'timeout',
    retryable: true,
  };
}

function sourceChangedError(): TaskErrorDescriptor {
  return {
    code: 'AI_HTML_LOCAL_PATCH_SOURCE_CHANGED',
    category: 'conflict',
    retryable: false,
  };
}

function normalizePrompt(value: string): string {
  const prompt = String(value ?? '')
    .normalize('NFKC')
    .trim();
  if (!prompt || prompt.length > AI_HTML_LOCAL_PATCH_MAX_PROMPT_LENGTH) {
    throw new BadRequestException('AI_HTML_LOCAL_PATCH_PROMPT_INVALID');
  }
  return prompt;
}

function normalizeTimeout(value: number | undefined): number {
  const timeout = value ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeout) || timeout < 1_000 || timeout > 600_000) {
    throw new BadRequestException('AI_HTML_LOCAL_PATCH_TIMEOUT_INVALID');
  }
  return timeout;
}

function normalizePositiveId(value: string, code: string): string {
  const id = String(value ?? '').trim();
  if (!/^[1-9][0-9]*$/.test(id)) throw new BadRequestException(code);
  return id;
}

function fingerprint(value: string): string {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

function elapsedSince(date: Date): number {
  return Math.max(0, Date.now() - date.getTime());
}
