import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import {
  buildPinnedHttpsRequestOptions,
  sendPinnedHttpsRequest,
} from './ai-provider-https-transport.service';
import type {
  AiProviderHttpRequest,
  AiProviderHttpsRequestFactory,
} from './ai-provider-https-transport.service';

function requestInput(
  overrides: Partial<AiProviderHttpRequest> = {},
): AiProviderHttpRequest {
  const url = new URL('https://api.example.com:8443/v1/chat/completions');
  return {
    target: {
      url,
      hostname: 'api.example.com',
      address: '8.8.8.8',
      family: 4,
      resolvedAddresses: [{ address: '8.8.8.8', family: 4 }],
    },
    headers: { authorization: 'Bearer protected-at-boundary' },
    body: Buffer.from('{}'),
    timeoutMs: 50,
    maxResponseBytes: 1024,
    ...overrides,
  };
}

function fakeClientRequest() {
  const emitter = new EventEmitter() as ClientRequest;
  emitter.destroy = jest.fn(() => emitter);
  emitter.end = jest.fn(() => emitter);
  return emitter;
}

describe('AI Provider pinned HTTPS transport', () => {
  it('connects to the validated address while preserving TLS SNI and Host', () => {
    const options = buildPinnedHttpsRequestOptions(requestInput());
    expect(options).toMatchObject({
      protocol: 'https:',
      hostname: '8.8.8.8',
      family: 4,
      port: 8443,
      servername: 'api.example.com',
      path: '/v1/chat/completions',
      agent: false,
      rejectUnauthorized: true,
    });
    expect(options.headers).toMatchObject({
      host: 'api.example.com:8443',
      'content-length': '2',
    });
  });

  it('fails with a diagnostic timeout without following any alternate target', async () => {
    const client = fakeClientRequest();
    const factory: AiProviderHttpsRequestFactory = jest.fn(() => client);
    await expect(
      sendPinnedHttpsRequest(requestInput({ timeoutMs: 5 }), factory),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_TIMEOUT' });
    expect(client.destroy).toHaveBeenCalled();
  });

  it('stops reading when the response body limit is exceeded', async () => {
    const client = fakeClientRequest();
    const response = new EventEmitter() as IncomingMessage;
    response.statusCode = 200;
    response.headers = {};
    response.destroy = jest.fn(() => response);
    let callback: ((message: IncomingMessage) => void) | undefined;
    const factory: AiProviderHttpsRequestFactory = jest.fn(
      (_options, handler) => {
        callback = handler;
        return client;
      },
    );
    (client.end as jest.Mock).mockImplementation(() => {
      callback!(response);
      setImmediate(() => response.emit('data', Buffer.alloc(1025)));
      return client;
    });

    await expect(
      sendPinnedHttpsRequest(requestInput({ maxResponseBytes: 1024 }), factory),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_RESPONSE_TOO_LARGE' });
    expect(response.destroy).toHaveBeenCalled();
  });

  it('actively destroys an in-flight request when cancelled', async () => {
    const client = fakeClientRequest();
    const factory: AiProviderHttpsRequestFactory = jest.fn(() => client);
    const controller = new AbortController();
    const pending = sendPinnedHttpsRequest(
      requestInput({ signal: controller.signal, timeoutMs: 5000 }),
      factory,
    );

    controller.abort();

    await expect(pending).rejects.toMatchObject({
      code: 'AI_PROVIDER_REQUEST_CANCELLED',
      category: 'cancelled',
      retryable: false,
    });
    expect(client.destroy).toHaveBeenCalled();
  });
});
