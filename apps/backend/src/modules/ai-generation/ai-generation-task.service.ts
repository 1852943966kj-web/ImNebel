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
import { createHash } from 'node:crypto';
import { DataSource, FindOptionsWhere, In } from 'typeorm';
import { AiGenerationTaskEntity } from '../../database/entities';
import { AiGenerationTaskStatus } from '../../database/enums/ai-generation.enums';
import {
  AiContextCompilationError,
  AiContextCompilerService,
  type AiContextCompilationResult,
} from '../ai-context/ai-context-compiler.service';
import {
  AiProviderClientError,
  toAiProviderClientError,
} from '../ai-provider/ai-provider-client.error';
import { AiProviderService } from '../ai-provider/ai-provider.service';
import { OpenAiCompatibleClientService } from '../ai-provider/openai-compatible-client.service';
import { buildAiGenerationMessages } from './ai-generation-prompt';
import {
  AiGenerationOutputError,
  parseAiGenerationCandidate,
} from './ai-generation-output';
import type { QueryAiGenerationTasksDto } from './dto/ai-generation.dto';
import {
  AI_GENERATION_DEFAULT_MAX_ATTEMPTS,
  AI_GENERATION_DEFAULT_TIMEOUT_MS,
  AI_GENERATION_MAX_PROMPT_LENGTH,
  AI_GENERATION_PROMPT_TEMPLATE_VERSION,
  type AiGenerationTaskErrorDescriptor,
  type AiGenerationTransientPayload,
  type CreateAiGenerationTaskInput,
  type RetryAiGenerationTaskInput,
} from './ai-generation.types';

const MAX_CONCURRENT_GENERATIONS = 2;
const RETRY_DELAY_MAX_MS = 5_000;
const TERMINAL_STATUSES = new Set<AiGenerationTaskStatus>([
  AiGenerationTaskStatus.SUCCEEDED,
  AiGenerationTaskStatus.FAILED,
  AiGenerationTaskStatus.CANCELLED,
]);

type ActiveExecution = {
  controller: AbortController;
  abortReason: 'cancel' | 'timeout' | 'shutdown' | null;
};

@Injectable()
export class AiGenerationTaskService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiGenerationTaskService.name);
  private readonly transientPayloads = new Map<
    string,
    AiGenerationTransientPayload
  >();
  private readonly queuedTaskIds: string[] = [];
  private readonly activeExecutions = new Map<string, ActiveExecution>();
  private activeCount = 0;
  private drainScheduled = false;
  private shuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly contextCompiler: AiContextCompilerService,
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

  getProviderOptions() {
    return this.providerService.getCallableOptions();
  }

  async createTask(
    input: CreateAiGenerationTaskInput,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    return this.createTaskInternal(input, actorId, null);
  }

  async retryTask(
    taskId: string,
    input: RetryAiGenerationTaskInput,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    const original = await this.requireOwnedTask(taskId, actorId);
    if (
      original.status !== AiGenerationTaskStatus.FAILED &&
      original.status !== AiGenerationTaskStatus.CANCELLED
    ) {
      throw new ConflictException('AI_GENERATION_TASK_NOT_RETRYABLE');
    }
    const prompt = normalizePrompt(input.prompt);
    if (promptFingerprint(prompt) !== original.promptFingerprint) {
      throw new BadRequestException('AI_GENERATION_RETRY_PROMPT_MISMATCH');
    }
    return this.createTaskInternal(
      {
        semanticModelVersionId: original.semanticModelVersionId,
        providerId: original.providerId,
        prompt,
        maxAttempts: original.maxAttempts,
        totalTimeoutMs: original.totalTimeoutMs,
      },
      actorId,
      original.id,
      original,
    );
  }

  async listTasks(
    query: QueryAiGenerationTasksDto,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    const repository = this.dataSource.getRepository(AiGenerationTaskEntity);
    const where: FindOptionsWhere<AiGenerationTaskEntity> = {
      createdBy: actorId,
    };
    if (query.status) where.status = query.status as AiGenerationTaskStatus;
    const [tasks, total] = await repository.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });
    return {
      list: tasks.map((task) => toTaskView(task, false)),
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async getTask(
    taskId: string,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    return toTaskView(await this.requireOwnedTask(taskId, actorId), true);
  }

  async cancelTask(
    taskId: string,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    taskId = normalizeTaskId(taskId);
    const result = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiGenerationTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task) throw new NotFoundException('AI_GENERATION_TASK_NOT_FOUND');
      if (task.status === AiGenerationTaskStatus.CANCELLED) {
        return { task, abort: false };
      }
      if (TERMINAL_STATUSES.has(task.status)) {
        throw new ConflictException('AI_GENERATION_TASK_ALREADY_TERMINAL');
      }

      const now = new Date();
      task.cancelRequestedAt = now;
      if (task.status === AiGenerationTaskStatus.QUEUED) {
        task.status = AiGenerationTaskStatus.CANCELLED;
        task.finishedAt = now;
        task.totalLatencyMs = Math.max(
          0,
          now.getTime() - task.createdAt.getTime(),
        );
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
    return toTaskView(result.task, true);
  }

  private async createTaskInternal(
    input: CreateAiGenerationTaskInput,
    actorId: string,
    retryOfTaskId: string | null,
    expectedContext?: Pick<
      AiGenerationTaskEntity,
      'semanticContentFingerprint' | 'contextFingerprint'
    >,
  ): Promise<Record<string, unknown>> {
    if (this.shuttingDown) {
      throw new ConflictException('AI_GENERATION_SERVICE_SHUTTING_DOWN');
    }
    const prompt = normalizePrompt(input.prompt);
    const maxAttempts = normalizeMaxAttempts(input.maxAttempts);
    const totalTimeoutMs = normalizeTotalTimeout(input.totalTimeoutMs);
    let compilation: AiContextCompilationResult;
    try {
      compilation = await this.contextCompiler.compilePublishedVersion(
        input.semanticModelVersionId,
      );
    } catch (error) {
      if (error instanceof AiContextCompilationError) {
        throw new ConflictException(error.code);
      }
      throw error;
    }
    if (
      expectedContext &&
      (compilation.source.semanticContentFingerprint !==
        expectedContext.semanticContentFingerprint ||
        compilation.contextFingerprint !== expectedContext.contextFingerprint)
    ) {
      throw new ConflictException('AI_GENERATION_RETRY_CONTEXT_CHANGED');
    }
    const provider = await this.providerService.resolveForInvocation(
      input.providerId,
    );

    const repository = this.dataSource.getRepository(AiGenerationTaskEntity);
    const task = await repository.save(
      repository.create({
        providerId: provider.providerId,
        providerType: provider.providerType,
        providerConfigRevision: provider.configRevision,
        modelName: provider.defaultModel,
        semanticModelId: compilation.source.semanticModelId,
        semanticModelVersionId: compilation.source.semanticModelVersionId,
        semanticModelVersionNo: compilation.source.semanticModelVersionNo,
        semanticContentFingerprint:
          compilation.source.semanticContentFingerprint,
        contextFingerprint: compilation.contextFingerprint,
        contextByteLength: compilation.byteLength,
        promptFingerprint: promptFingerprint(prompt),
        promptLength: prompt.length,
        templateVersion: AI_GENERATION_PROMPT_TEMPLATE_VERSION,
        status: AiGenerationTaskStatus.QUEUED,
        progressPercent: 0,
        attemptCount: 0,
        maxAttempts,
        totalTimeoutMs,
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
        candidateBundle: null,
        candidateFingerprint: null,
        createdBy: actorId,
        retryOfTaskId,
      }),
    );

    this.transientPayloads.set(task.id, { prompt, compilation });
    this.queuedTaskIds.push(task.id);
    this.scheduleDrain();
    return toTaskView(task, true);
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
      this.activeCount < MAX_CONCURRENT_GENERATIONS &&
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
      this.logger.error(`AI generation task ${taskId} failed unexpectedly`);
      try {
        await this.failTask(taskId, internalExecutionError());
      } catch {
        this.logger.error(
          `AI generation task ${taskId} could not persist its failure state`,
        );
      }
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
        code: 'AI_GENERATION_TRANSIENT_INPUT_MISSING',
        category: 'execution',
        retryable: true,
        retryAfterMs: null,
      });
      return;
    }

    const execution: ActiveExecution = {
      controller: new AbortController(),
      abortReason: null,
    };
    this.activeExecutions.set(taskId, execution);
    let deadlineTimer: NodeJS.Timeout | undefined;
    try {
      let task = await this.beginAttempt(taskId);
      if (!task) return;
      const deadlineAt = task.createdAt.getTime() + task.totalTimeoutMs;
      const deadlineDelay = deadlineAt - Date.now();
      if (deadlineDelay <= 0) {
        await this.failTask(taskId, totalTimeoutError());
        return;
      }
      deadlineTimer = setTimeout(() => {
        execution.abortReason = 'timeout';
        execution.controller.abort();
      }, deadlineDelay);

      while (!this.shuttingDown) {
        if (execution.controller.signal.aborted) {
          await this.finishAborted(taskId, execution.abortReason);
          return;
        }
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 0) {
          await this.failTask(taskId, totalTimeoutError());
          return;
        }

        let completion: Awaited<
          ReturnType<OpenAiCompatibleClientService['complete']>
        >;
        try {
          completion = await this.providerClient.complete({
            providerId: task.providerId,
            expectedConfigRevision: task.providerConfigRevision,
            actorId: task.createdBy,
            operation: 'html_generate',
            signal: execution.controller.signal,
            timeoutMs: remainingMs,
            messages: buildAiGenerationMessages(
              payload.prompt,
              payload.compilation.canonicalJson,
            ),
          });
        } catch (error) {
          if (execution.controller.signal.aborted) {
            await this.finishAborted(taskId, execution.abortReason);
            return;
          }
          const descriptor = describeTaskError(error);
          const now = Date.now();
          if (
            !descriptor.retryable ||
            task.attemptCount >= task.maxAttempts ||
            now >= deadlineAt
          ) {
            await this.failTask(
              taskId,
              now >= deadlineAt ? totalTimeoutError() : descriptor,
            );
            return;
          }

          const retryDelayMs = Math.min(
            descriptor.retryAfterMs ?? 250 * 2 ** (task.attemptCount - 1),
            RETRY_DELAY_MAX_MS,
            Math.max(0, deadlineAt - now),
          );
          if (retryDelayMs > 0) {
            await waitForRetry(retryDelayMs, execution.controller.signal);
          }
          if (execution.controller.signal.aborted) {
            await this.finishAborted(taskId, execution.abortReason);
            return;
          }
          task = await this.beginAttempt(taskId);
          if (!task) return;
          continue;
        }

        if (execution.controller.signal.aborted) {
          await this.finishAborted(taskId, execution.abortReason);
          return;
        }
        let candidate: ReturnType<typeof parseAiGenerationCandidate>;
        try {
          candidate = parseAiGenerationCandidate(
            completion.content,
            payload.compilation.context,
          );
        } catch (error) {
          await this.failTask(
            taskId,
            error instanceof AiGenerationOutputError
              ? describeTaskError(error)
              : internalExecutionError(),
            completion,
          );
          return;
        }
        try {
          await this.finishSucceeded(taskId, completion, candidate);
        } catch {
          await this.failTask(taskId, internalExecutionError(), completion);
        }
        return;
      }
    } finally {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      this.activeExecutions.delete(taskId);
    }
  }

  private async beginAttempt(
    taskId: string,
  ): Promise<AiGenerationTaskEntity | null> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiGenerationTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return null;
      if (task.cancelRequestedAt) {
        task.status = AiGenerationTaskStatus.CANCELLED;
        task.finishedAt = new Date();
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await repository.save(task);
        return null;
      }
      if (
        task.status !== AiGenerationTaskStatus.QUEUED &&
        task.status !== AiGenerationTaskStatus.RUNNING
      ) {
        return null;
      }
      if (task.attemptCount >= task.maxAttempts) {
        task.status = AiGenerationTaskStatus.FAILED;
        task.finishedAt = new Date();
        task.errorCode = 'AI_GENERATION_ATTEMPT_LIMIT_REACHED';
        task.errorCategory = 'execution';
        task.errorRetryable = false;
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await repository.save(task);
        return null;
      }
      task.status = AiGenerationTaskStatus.RUNNING;
      task.startedAt ??= new Date();
      task.attemptCount += 1;
      task.progressPercent = Math.min(90, 10 + task.attemptCount * 20);
      task.errorCode = null;
      task.errorCategory = null;
      task.errorRetryable = null;
      return repository.save(task);
    });
  }

  private async finishSucceeded(
    taskId: string,
    completion: Awaited<ReturnType<OpenAiCompatibleClientService['complete']>>,
    candidate: ReturnType<typeof parseAiGenerationCandidate>,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiGenerationTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return;
      if (task.cancelRequestedAt) {
        task.status = AiGenerationTaskStatus.CANCELLED;
        task.finishedAt = new Date();
        task.totalLatencyMs = elapsedSince(task.createdAt);
        await repository.save(task);
        return;
      }
      if (Date.now() >= task.createdAt.getTime() + task.totalTimeoutMs) {
        task.status = AiGenerationTaskStatus.FAILED;
        task.finishedAt = new Date();
        task.errorCode = 'AI_GENERATION_TOTAL_TIMEOUT';
        task.errorCategory = 'timeout';
        task.errorRetryable = true;
        task.totalLatencyMs = elapsedSince(task.createdAt);
        task.candidateBundle = null;
        task.candidateFingerprint = null;
        await repository.save(task);
        return;
      }
      task.status = AiGenerationTaskStatus.SUCCEEDED;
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
      task.candidateBundle = candidate.bundle;
      task.candidateFingerprint = candidate.fingerprint;
      await repository.save(task);
    });
  }

  private async finishCancelled(taskId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiGenerationTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return;
      task.status = AiGenerationTaskStatus.CANCELLED;
      task.cancelRequestedAt ??= new Date();
      task.finishedAt = new Date();
      task.totalLatencyMs = elapsedSince(task.createdAt);
      task.candidateBundle = null;
      task.candidateFingerprint = null;
      await repository.save(task);
    });
  }

  private async finishAborted(
    taskId: string,
    reason: ActiveExecution['abortReason'],
  ): Promise<void> {
    if (reason === 'timeout') {
      await this.failTask(taskId, totalTimeoutError());
      return;
    }
    if (reason === 'shutdown') return;
    await this.finishCancelled(taskId);
  }

  private async failTask(
    taskId: string,
    error: AiGenerationTaskErrorDescriptor,
    completion?: Awaited<ReturnType<OpenAiCompatibleClientService['complete']>>,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiGenerationTaskEntity);
      const task = await repository.findOne({
        where: { id: taskId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task || TERMINAL_STATUSES.has(task.status)) return;
      if (task.cancelRequestedAt) {
        task.status = AiGenerationTaskStatus.CANCELLED;
      } else {
        task.status = AiGenerationTaskStatus.FAILED;
        task.errorCode = normalizeDiagnosticCode(error.code);
        task.errorCategory = normalizeDiagnosticCategory(error.category);
        task.errorRetryable = error.retryable;
      }
      if (completion) {
        task.providerRequestId = completion.requestId;
        task.finishReason = completion.finishReason;
        task.promptTokens = completion.usage.promptTokens;
        task.completionTokens = completion.usage.completionTokens;
        task.totalTokens = completion.usage.totalTokens;
        task.providerLatencyMs = completion.latencyMs;
      }
      task.finishedAt = new Date();
      task.totalLatencyMs = elapsedSince(task.createdAt);
      task.candidateBundle = null;
      task.candidateFingerprint = null;
      await repository.save(task);
    });
  }

  private async failInterruptedTasks(): Promise<void> {
    const repository = this.dataSource.getRepository(AiGenerationTaskEntity);
    const tasks = await repository.find({
      where: {
        status: In([
          AiGenerationTaskStatus.QUEUED,
          AiGenerationTaskStatus.RUNNING,
        ]),
      },
    });
    for (const task of tasks) {
      task.status = task.cancelRequestedAt
        ? AiGenerationTaskStatus.CANCELLED
        : AiGenerationTaskStatus.FAILED;
      task.finishedAt = new Date();
      task.totalLatencyMs = elapsedSince(task.createdAt);
      task.candidateBundle = null;
      task.candidateFingerprint = null;
      if (task.status === AiGenerationTaskStatus.FAILED) {
        task.errorCode = 'AI_GENERATION_EXECUTION_INTERRUPTED';
        task.errorCategory = 'execution';
        task.errorRetryable = true;
      }
      await repository.save(task);
    }
  }

  private async requireOwnedTask(
    taskId: string,
    actorId: string,
  ): Promise<AiGenerationTaskEntity> {
    taskId = normalizeTaskId(taskId);
    const task = await this.dataSource
      .getRepository(AiGenerationTaskEntity)
      .findOne({ where: { id: taskId, createdBy: actorId } });
    if (!task) throw new NotFoundException('AI_GENERATION_TASK_NOT_FOUND');
    return task;
  }
}

function toTaskView(
  task: AiGenerationTaskEntity,
  includeCandidate: boolean,
): Record<string, unknown> {
  return {
    id: task.id,
    status: task.status,
    progressPercent: task.progressPercent,
    attemptCount: task.attemptCount,
    maxAttempts: task.maxAttempts,
    totalTimeoutMs: task.totalTimeoutMs,
    provider: {
      id: task.providerId,
      type: task.providerType,
      model: task.modelName,
      configRevision: task.providerConfigRevision,
      requestId: task.providerRequestId,
      finishReason: task.finishReason,
    },
    semanticContext: {
      modelId: task.semanticModelId,
      versionId: task.semanticModelVersionId,
      versionNo: task.semanticModelVersionNo,
      sourceFingerprint: task.semanticContentFingerprint,
      contextFingerprint: task.contextFingerprint,
      byteLength: task.contextByteLength,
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
    cancelRequestedAt: task.cancelRequestedAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    createdAt: task.createdAt,
    retryOfTaskId: task.retryOfTaskId,
    candidateState:
      task.status === AiGenerationTaskStatus.SUCCEEDED
        ? 'pending_security_validation'
        : null,
    candidateFingerprint: task.candidateFingerprint,
    candidate:
      includeCandidate && task.status === AiGenerationTaskStatus.SUCCEEDED
        ? task.candidateBundle
        : undefined,
  };
}

function describeTaskError(error: unknown): AiGenerationTaskErrorDescriptor {
  if (error instanceof AiGenerationOutputError) {
    return {
      code: error.code,
      category: error.category,
      retryable: error.retryable,
      retryAfterMs: null,
    };
  }
  if (error instanceof HttpException) {
    const code = normalizeHttpExceptionCode(error);
    return {
      code,
      category: 'configuration',
      retryable: false,
      retryAfterMs: null,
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
    retryAfterMs: providerError.retryAfterMs,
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
  return normalizeDiagnosticCode(
    typeof message === 'string'
      ? message
      : 'AI_GENERATION_PROVIDER_UNAVAILABLE',
  );
}

function totalTimeoutError(): AiGenerationTaskErrorDescriptor {
  return {
    code: 'AI_GENERATION_TOTAL_TIMEOUT',
    category: 'timeout',
    retryable: true,
    retryAfterMs: null,
  };
}

function internalExecutionError(): AiGenerationTaskErrorDescriptor {
  return {
    code: 'AI_GENERATION_INTERNAL_ERROR',
    category: 'execution',
    retryable: true,
    retryAfterMs: null,
  };
}

function normalizePrompt(value: string): string {
  const prompt = String(value ?? '')
    .normalize('NFKC')
    .trim();
  if (!prompt || prompt.length > AI_GENERATION_MAX_PROMPT_LENGTH) {
    throw new BadRequestException('AI_GENERATION_PROMPT_INVALID');
  }
  return prompt;
}

function normalizeTaskId(value: string): string {
  const taskId = String(value ?? '').trim();
  if (!/^[1-9][0-9]*$/.test(taskId)) {
    throw new BadRequestException('AI_GENERATION_TASK_ID_INVALID');
  }
  return taskId;
}

function promptFingerprint(prompt: string): string {
  return `sha256:${createHash('sha256').update(prompt, 'utf8').digest('hex')}`;
}

function normalizeMaxAttempts(value: number | undefined): number {
  const attempts = value ?? AI_GENERATION_DEFAULT_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > 3) {
    throw new BadRequestException('AI_GENERATION_MAX_ATTEMPTS_INVALID');
  }
  return attempts;
}

function normalizeTotalTimeout(value: number | undefined): number {
  const timeoutMs = value ?? AI_GENERATION_DEFAULT_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1_000 ||
    timeoutMs > 600_000
  ) {
    throw new BadRequestException('AI_GENERATION_TIMEOUT_INVALID');
  }
  return timeoutMs;
}

function normalizeDiagnosticCode(value: string): string {
  const code = String(value ?? '').trim();
  return /^[A-Z][A-Z0-9_]{0,95}$/.test(code)
    ? code
    : 'AI_GENERATION_EXECUTION_FAILED';
}

function normalizeDiagnosticCategory(value: string): string {
  const category = String(value ?? '')
    .trim()
    .toLowerCase();
  return /^[a-z][a-z0-9_-]{0,31}$/.test(category) ? category : 'execution';
}

function elapsedSince(date: Date): number {
  return Math.max(0, Date.now() - date.getTime());
}

function waitForRetry(timeoutMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(finish, timeoutMs);
    signal.addEventListener('abort', finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}
