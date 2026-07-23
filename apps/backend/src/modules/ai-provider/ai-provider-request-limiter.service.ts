import { Injectable } from '@nestjs/common';
import { AiProviderClientError } from './ai-provider-client.error';

type ProviderLimitState = {
  inFlight: number;
  requestTimes: number[];
};

@Injectable()
export class AiProviderRequestLimiterService {
  private readonly states = new Map<string, ProviderLimitState>();

  acquire(
    providerId: string,
    requestsPerMinute: number,
    maxConcurrency: number,
  ): () => void {
    const now = Date.now();
    const state = this.states.get(providerId) ?? {
      inFlight: 0,
      requestTimes: [],
    };
    state.requestTimes = state.requestTimes.filter(
      (requestedAt) => requestedAt > now - 60_000,
    );
    this.states.set(providerId, state);
    if (state.inFlight >= maxConcurrency) {
      throw new AiProviderClientError(
        'AI_PROVIDER_CONCURRENCY_LIMIT_EXCEEDED',
        'capacity',
        true,
      );
    }
    if (state.requestTimes.length >= requestsPerMinute) {
      const retryAfterMs = Math.max(1, state.requestTimes[0] + 60_000 - now);
      throw new AiProviderClientError(
        'AI_PROVIDER_LOCAL_RATE_LIMITED',
        'capacity',
        true,
        null,
        retryAfterMs,
      );
    }
    state.inFlight += 1;
    state.requestTimes.push(now);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      state.inFlight = Math.max(0, state.inFlight - 1);
    };
  }
}
