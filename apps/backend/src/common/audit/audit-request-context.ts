import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

export interface AuditRequestContextValue {
  requestId: string;
  sourceIp: string | null;
}

@Injectable()
export class AuditRequestContext {
  private readonly storage = new AsyncLocalStorage<AuditRequestContextValue>();

  run<T extends (...args: any[]) => any>(request: { requestId?: string; ip?: string }, next: T) {
    const value: AuditRequestContextValue = {
      requestId: request.requestId ?? randomUUID(),
      sourceIp: request.ip ?? null,
    };
    request.requestId = value.requestId;
    return this.storage.run(value, next);
  }

  get(): AuditRequestContextValue | undefined {
    return this.storage.getStore();
  }
}
