import {
  AI_HTML_GENERATION_MAX_BUNDLE_BYTES,
  stableFingerprint,
  validateAiHtmlGenerationCandidateAgainstContext,
  type AiSemanticContextV1,
} from '@sanqingqi/schemas';
import { semanticModelVersionReference } from './ai-generation-prompt';
import type { AiGenerationParsedCandidate } from './ai-generation.types';

export class AiGenerationOutputError extends Error {
  readonly category = 'output';
  readonly retryable = false;

  constructor(readonly code: string) {
    super(code);
    this.name = 'AiGenerationOutputError';
  }
}

export function parseAiGenerationCandidate(
  rawContent: string,
  context: AiSemanticContextV1,
): AiGenerationParsedCandidate {
  if (
    typeof rawContent !== 'string' ||
    Buffer.byteLength(rawContent, 'utf8') > AI_HTML_GENERATION_MAX_BUNDLE_BYTES
  ) {
    throw new AiGenerationOutputError('AI_GENERATION_OUTPUT_TOO_LARGE');
  }

  const text = rawContent.trim();
  if (!text || text.startsWith('```') || text.endsWith('```')) {
    throw new AiGenerationOutputError('AI_GENERATION_OUTPUT_NOT_JSON');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AiGenerationOutputError('AI_GENERATION_OUTPUT_NOT_JSON');
  }

  const semanticVersion = semanticModelVersionReference(
    context.model.code,
    context.model.versionNo,
  );
  const validation = validateAiHtmlGenerationCandidateAgainstContext(
    parsed,
    context,
    semanticVersion,
  );
  if (!validation.ok) {
    throw new AiGenerationOutputError('AI_GENERATION_OUTPUT_CONTRACT_INVALID');
  }

  return {
    bundle: validation.value,
    fingerprint: stableFingerprint(validation.value),
  };
}
