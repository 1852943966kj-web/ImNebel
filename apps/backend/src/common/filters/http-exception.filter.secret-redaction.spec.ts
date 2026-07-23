import { BadRequestException } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

describe('HttpExceptionFilter secret redaction', () => {
  it('removes credentials from exception messages and structured data', () => {
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ requestId: 'test-request-id' }),
      }),
    };
    const exception = new BadRequestException({
      message: 'password=plain-password Authorization: Bearer bearer-token',
      data: {
        apiKey: 'provider-key',
        nested: { token: 'nested-token' },
        details: 'Authorization: Bearer details-token',
      },
    });

    new HttpExceptionFilter().catch(exception, host as any);

    expect(status).toHaveBeenCalledWith(400);
    const serialized = JSON.stringify(json.mock.calls[0][0]);
    expect(serialized).not.toContain('plain-password');
    expect(serialized).not.toContain('bearer-token');
    expect(serialized).not.toContain('provider-key');
    expect(serialized).not.toContain('nested-token');
    expect(serialized).not.toContain('details-token');
    expect(json.mock.calls[0][0]).toMatchObject({
      message: 'password=****** Authorization: Bearer ******',
      data: {
        apiKey: '******',
        nested: { token: '******' },
        details: 'Authorization: Bearer ******',
      },
    });
  });
});
