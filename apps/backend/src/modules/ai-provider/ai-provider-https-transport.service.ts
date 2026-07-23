import { Injectable } from '@nestjs/common';
import { request } from 'node:https';
import { isIP } from 'node:net';
import type {
  ClientRequest,
  IncomingHttpHeaders,
  IncomingMessage,
} from 'node:http';
import type { RequestOptions } from 'node:https';
import { AiProviderClientError } from './ai-provider-client.error';
import type { AiProviderResolvedTarget } from './ai-provider-egress.service';

export type AiProviderHttpRequest = {
  target: AiProviderResolvedTarget;
  headers: Record<string, string>;
  body: Buffer;
  timeoutMs: number;
  maxResponseBytes: number;
  signal?: AbortSignal;
};

export type AiProviderHttpResponse = {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
};

export interface AiProviderHttpTransport {
  send(input: AiProviderHttpRequest): Promise<AiProviderHttpResponse>;
}

export type AiProviderHttpsRequestFactory = (
  options: RequestOptions,
  callback: (response: IncomingMessage) => void,
) => ClientRequest;

@Injectable()
export class AiProviderHttpsTransportService implements AiProviderHttpTransport {
  send(input: AiProviderHttpRequest): Promise<AiProviderHttpResponse> {
    return sendPinnedHttpsRequest(input);
  }
}

export function buildPinnedHttpsRequestOptions(
  input: AiProviderHttpRequest,
): RequestOptions {
  const hostname = input.target.hostname;
  const endpoint = input.target.url;
  return {
    protocol: 'https:',
    hostname: input.target.address,
    family: input.target.family,
    port: endpoint.port ? Number(endpoint.port) : 443,
    servername: isIP(hostname) ? undefined : hostname,
    method: 'POST',
    path: `${endpoint.pathname}${endpoint.search}`,
    headers: {
      ...input.headers,
      host: endpoint.host,
      'content-length': String(input.body.byteLength),
    },
    agent: false,
    rejectUnauthorized: true,
  };
}

export function sendPinnedHttpsRequest(
  input: AiProviderHttpRequest,
  requestFactory: AiProviderHttpsRequestFactory = request,
): Promise<AiProviderHttpResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const deadline: { timer?: NodeJS.Timeout } = {};
    const finish = (
      error?: AiProviderClientError,
      response?: AiProviderHttpResponse,
    ) => {
      if (settled) return;
      settled = true;
      if (deadline.timer) clearTimeout(deadline.timer);
      input.signal?.removeEventListener('abort', abortRequest);
      if (error) reject(error);
      else resolve(response!);
    };
    const abortRequest = () => {
      finish(
        new AiProviderClientError(
          'AI_PROVIDER_REQUEST_CANCELLED',
          'cancelled',
          false,
        ),
      );
      clientRequest.destroy();
    };
    const clientRequest = requestFactory(
      buildPinnedHttpsRequestOptions(input),
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buffer.byteLength;
          if (size > input.maxResponseBytes) {
            finish(
              new AiProviderClientError(
                'AI_PROVIDER_RESPONSE_TOO_LARGE',
                'protocol',
                false,
                response.statusCode ?? null,
              ),
            );
            response.destroy();
            clientRequest.destroy();
            return;
          }
          chunks.push(buffer);
        });
        response.on('end', () => {
          finish(undefined, {
            statusCode: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks, size),
          });
        });
        response.on('error', () => {
          finish(
            new AiProviderClientError(
              'AI_PROVIDER_NETWORK_ERROR',
              'upstream',
              true,
            ),
          );
        });
        response.on('aborted', () => {
          finish(
            new AiProviderClientError(
              'AI_PROVIDER_NETWORK_ERROR',
              'upstream',
              true,
            ),
          );
        });
      },
    );
    if (input.signal?.aborted) {
      abortRequest();
      return;
    }
    input.signal?.addEventListener('abort', abortRequest, { once: true });
    deadline.timer = setTimeout(() => {
      finish(new AiProviderClientError('AI_PROVIDER_TIMEOUT', 'timeout', true));
      clientRequest.destroy();
    }, input.timeoutMs);
    clientRequest.on('error', () => {
      finish(
        new AiProviderClientError(
          'AI_PROVIDER_NETWORK_ERROR',
          'upstream',
          true,
        ),
      );
    });
    clientRequest.end(input.body);
  });
}
