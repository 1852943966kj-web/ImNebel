import type { AiProviderDnsResolver } from './ai-provider-egress.service';
import { AiProviderEgressService } from './ai-provider-egress.service';

function createResolver(addresses: Array<{ address: string; family: 4 | 6 }>) {
  return {
    lookup: jest.fn(async () => addresses),
  } satisfies AiProviderDnsResolver;
}

describe('AiProviderEgressService', () => {
  it.each([
    ['127.0.0.1', 4],
    ['10.0.0.8', 4],
    ['172.16.0.8', 4],
    ['192.168.1.8', 4],
    ['169.254.169.254', 4],
    ['100.100.100.200', 4],
    ['192.0.2.10', 4],
    ['224.0.0.1', 4],
    ['::1', 6],
    ['fc00::1', 6],
    ['fe80::1', 6],
    ['::ffff:127.0.0.1', 6],
    ['2001:1::1', 6],
    ['2001:db8::1', 6],
    ['2002:0a00:0001::1', 6],
    ['3ffe::1', 6],
  ] as const)(
    'rejects non-public resolved address %s',
    async (address, family) => {
      const service = new AiProviderEgressService(
        createResolver([{ address, family }]),
      );
      await expect(
        service.resolve(new URL('https://provider.example.com/v1/chat')),
      ).rejects.toMatchObject({ code: 'AI_PROVIDER_SSRF_TARGET_BLOCKED' });
    },
  );

  it('rejects the entire DNS answer when any address is private', async () => {
    const service = new AiProviderEgressService(
      createResolver([
        { address: '8.8.8.8', family: 4 },
        { address: '10.0.0.9', family: 4 },
      ]),
    );
    await expect(
      service.resolve(new URL('https://provider.example.com/v1/chat')),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_SSRF_TARGET_BLOCKED' });
  });

  it('resolves every request again and pins the selected public address', async () => {
    const resolver = {
      lookup: jest
        .fn()
        .mockResolvedValueOnce([{ address: '8.8.8.8', family: 4 }])
        .mockResolvedValueOnce([{ address: '10.0.0.9', family: 4 }]),
    } as AiProviderDnsResolver;
    const service = new AiProviderEgressService(resolver);
    const endpoint = new URL('https://provider.example.com/v1/chat');

    await expect(service.resolve(endpoint)).resolves.toMatchObject({
      hostname: 'provider.example.com',
      address: '8.8.8.8',
      family: 4,
    });
    await expect(service.resolve(endpoint)).rejects.toMatchObject({
      code: 'AI_PROVIDER_SSRF_TARGET_BLOCKED',
    });
    expect(resolver.lookup).toHaveBeenCalledTimes(2);
  });

  it('accepts public IPv4 and IPv6 addresses', async () => {
    const ipv4 = new AiProviderEgressService(
      createResolver([{ address: '8.8.8.8', family: 4 }]),
    );
    const ipv6 = new AiProviderEgressService(
      createResolver([{ address: '2606:4700:4700::1111', family: 6 }]),
    );
    await expect(
      ipv4.resolve(new URL('https://provider.example.com/chat')),
    ).resolves.toMatchObject({ address: '8.8.8.8' });
    await expect(
      ipv6.resolve(new URL('https://provider.example.com/chat')),
    ).resolves.toMatchObject({ address: '2606:4700:4700::1111' });
  });

  it('blocks local and metadata hostnames before DNS resolution', async () => {
    const resolver = createResolver([{ address: '8.8.8.8', family: 4 }]);
    const service = new AiProviderEgressService(resolver);
    await expect(
      service.resolve(
        new URL('https://metadata.google.internal/computeMetadata'),
      ),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_SSRF_TARGET_BLOCKED' });
    expect(resolver.lookup).not.toHaveBeenCalled();
  });

  it('applies a diagnostic timeout to DNS resolution', async () => {
    jest.useFakeTimers();
    try {
      const service = new AiProviderEgressService({
        lookup: jest.fn(() => new Promise(() => undefined)),
      });
      const pending = service.resolve(
        new URL('https://provider.example.com/chat'),
        100,
      );
      const rejection = expect(pending).rejects.toMatchObject({
        code: 'AI_PROVIDER_DNS_TIMEOUT',
        category: 'timeout',
        retryable: true,
      });
      await jest.advanceTimersByTimeAsync(100);
      await rejection;
    } finally {
      jest.useRealTimers();
    }
  });
});
