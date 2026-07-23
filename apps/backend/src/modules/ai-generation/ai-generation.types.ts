import type {
  AiHtmlGenerationCandidateBundle,
  AiSemanticContextV1,
} from '@sanqingqi/schemas';
import type { AiContextCompilationResult } from '../ai-context/ai-context-compiler.service';

export const AI_GENERATION_PROMPT_TEMPLATE_VERSION = 'ai-html-generation-v2';
export const AI_GENERATION_DEFAULT_MAX_ATTEMPTS = 3;
export const AI_GENERATION_DEFAULT_TIMEOUT_MS = 180_000;
export const AI_GENERATION_MAX_PROMPT_LENGTH = 20_000;

export type CreateAiGenerationTaskInput = {
  semanticModelVersionId: string;
  providerId?: string;
  prompt: string;
  maxAttempts?: number;
  totalTimeoutMs?: number;
};

export type RetryAiGenerationTaskInput = {
  prompt: string;
};

export type AiGenerationTransientPayload = {
  prompt: string;
  compilation: AiContextCompilationResult;
};

export type AiGenerationParsedCandidate = {
  bundle: AiHtmlGenerationCandidateBundle;
  fingerprint: string;
};

export type AiGenerationTaskErrorDescriptor = {
  code: string;
  category: string;
  retryable: boolean;
  retryAfterMs: number | null;
};

export type AiGenerationPromptContext = Pick<
  AiSemanticContextV1,
  'model' | 'entities' | 'relationships' | 'metrics' | 'policy'
>;
