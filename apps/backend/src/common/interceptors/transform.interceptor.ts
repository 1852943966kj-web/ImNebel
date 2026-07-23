import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { randomUUID } from 'node:crypto';

export interface SuccessResponse<T> {
  code: number;
  message: string;
  data: T;
  requestId: string;
}

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, SuccessResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<SuccessResponse<T>> {
    const request = context.switchToHttp().getRequest<{ requestId?: string }>();
    const requestId = request.requestId ?? randomUUID();

    return next.handle().pipe(
      map((data) => {
        // Idempotency: if the response is already wrapped, return as-is
        if (
          data !== null &&
          data !== undefined &&
          typeof data === 'object' &&
          'code' in (data as Record<string, unknown>) &&
          'message' in (data as Record<string, unknown>) &&
          'data' in (data as Record<string, unknown>)
        ) {
          return data as unknown as SuccessResponse<T>;
        }

        return {
          code: 0,
          message: 'success',
          data,
          requestId,
        };
      }),
    );
  }
}
