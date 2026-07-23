import { AuditRequestContext } from './audit-request-context';

describe('AuditRequestContext', () => {
  it('keeps request id and source IP available across async work', async () => {
    const context = new AuditRequestContext();
    const request: { requestId?: string; ip?: string } = { ip: '127.0.0.8' };

    const value = await new Promise<{ requestId: string; sourceIp: string | null }>((resolve) => {
      context.run(request, async () => {
        await Promise.resolve();
        resolve(context.get()!);
      });
    });

    expect(value.requestId).toBe(request.requestId);
    expect(value.sourceIp).toBe('127.0.0.8');
  });
});
