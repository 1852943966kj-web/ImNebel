export type AiProviderErrorCategory =
  | 'configuration'
  | 'security'
  | 'capacity'
  | 'timeout'
  | 'authentication'
  | 'upstream'
  | 'protocol'
  | 'audit'
  | 'cancelled';

export class AiProviderClientError extends Error {
  constructor(
    readonly code: string,
    readonly category: AiProviderErrorCategory,
    readonly retryable: boolean,
    readonly upstreamHttpStatus: number | null = null,
    readonly retryAfterMs: number | null = null,
  ) {
    super(code);
    this.name = 'AiProviderClientError';
  }
}

export function toAiProviderClientError(error: unknown): AiProviderClientError {
  if (error instanceof AiProviderClientError) return error;
  return new AiProviderClientError(
    'AI_PROVIDER_REQUEST_FAILED',
    'upstream',
    true,
  );
}
