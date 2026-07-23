import {
  AI_HTML_LOCAL_PATCH_MAX_OUTPUT_BYTES,
  buildAiHtmlLocalPatchProposal,
  type AiHtmlLocalPatchContextDescriptor,
  type AiHtmlLocalPatchProposalDescriptor,
} from '@sanqingqi/schemas';

export class AiHtmlLocalPatchOutputError extends Error {
  readonly category = 'output';
  readonly retryable = false;

  constructor(readonly code: string) {
    super(code);
    this.name = 'AiHtmlLocalPatchOutputError';
  }
}

export function parseAiHtmlLocalPatchOutput(
  rawContent: string,
  context: AiHtmlLocalPatchContextDescriptor,
): AiHtmlLocalPatchProposalDescriptor {
  if (
    typeof rawContent !== 'string' ||
    Buffer.byteLength(rawContent, 'utf8') > AI_HTML_LOCAL_PATCH_MAX_OUTPUT_BYTES
  ) {
    throw new AiHtmlLocalPatchOutputError(
      'AI_HTML_LOCAL_PATCH_OUTPUT_TOO_LARGE',
    );
  }
  const text = rawContent.trim();
  if (!text || text.startsWith('```') || text.endsWith('```')) {
    throw new AiHtmlLocalPatchOutputError(
      'AI_HTML_LOCAL_PATCH_OUTPUT_NOT_JSON',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AiHtmlLocalPatchOutputError(
      'AI_HTML_LOCAL_PATCH_OUTPUT_NOT_JSON',
    );
  }
  const proposal = buildAiHtmlLocalPatchProposal(context, parsed);
  if (!proposal.ok) {
    throw new AiHtmlLocalPatchOutputError(
      'AI_HTML_LOCAL_PATCH_OUTPUT_CONTRACT_INVALID',
    );
  }
  return proposal.value;
}
