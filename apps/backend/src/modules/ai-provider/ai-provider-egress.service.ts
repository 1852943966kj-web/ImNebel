import { Inject, Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AiProviderClientError } from './ai-provider-client.error';

export const AI_PROVIDER_DNS_RESOLVER = Symbol('AI_PROVIDER_DNS_RESOLVER');

export type AiProviderDnsAddress = {
  address: string;
  family: 4 | 6;
};

export interface AiProviderDnsResolver {
  lookup(hostname: string): Promise<AiProviderDnsAddress[]>;
}

export type AiProviderResolvedTarget = {
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
  resolvedAddresses: readonly AiProviderDnsAddress[];
};

@Injectable()
export class SystemAiProviderDnsResolver implements AiProviderDnsResolver {
  async lookup(hostname: string): Promise<AiProviderDnsAddress[]> {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.map((item) => ({
      address: item.address,
      family: item.family === 6 ? 6 : 4,
    }));
  }
}

@Injectable()
export class AiProviderEgressService {
  constructor(
    @Inject(AI_PROVIDER_DNS_RESOLVER)
    private readonly resolver: AiProviderDnsResolver,
  ) {}

  async resolve(
    url: URL,
    timeoutMs = 10_000,
  ): Promise<AiProviderResolvedTarget> {
    assertSafeHttpsUrl(url);
    const hostname = normalizeHostname(url.hostname);
    assertSafeHostname(hostname);

    let addresses: AiProviderDnsAddress[];
    const literalFamily = isIP(hostname);
    if (literalFamily) {
      addresses = [{ address: hostname, family: literalFamily === 6 ? 6 : 4 }];
    } else {
      try {
        addresses = await resolveWithTimeout(
          this.resolver.lookup(hostname),
          timeoutMs,
        );
      } catch (error) {
        if (
          error instanceof AiProviderClientError &&
          error.code === 'AI_PROVIDER_DNS_TIMEOUT'
        ) {
          throw error;
        }
        throw new AiProviderClientError(
          'AI_PROVIDER_DNS_RESOLUTION_FAILED',
          'security',
          true,
        );
      }
    }

    const unique = deduplicateAddresses(addresses);
    if (unique.length === 0) {
      throw new AiProviderClientError(
        'AI_PROVIDER_DNS_RESOLUTION_FAILED',
        'security',
        true,
      );
    }
    for (const address of unique) assertPublicAddress(address);

    const selected = unique[0];
    return {
      url: new URL(url.toString()),
      hostname,
      address: selected.address,
      family: selected.family,
      resolvedAddresses: unique,
    };
  }
}

async function resolveWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const duration = Math.max(1, Math.trunc(timeoutMs));
  const deadline: { timer?: NodeJS.Timeout } = {};
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_resolve, reject) => {
        deadline.timer = setTimeout(
          () =>
            reject(
              new AiProviderClientError(
                'AI_PROVIDER_DNS_TIMEOUT',
                'timeout',
                true,
              ),
            ),
          duration,
        );
      }),
    ]);
  } finally {
    if (deadline.timer) clearTimeout(deadline.timer);
  }
}

function assertSafeHttpsUrl(url: URL): void {
  if (
    url.protocol !== 'https:' ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new AiProviderClientError(
      'AI_PROVIDER_HTTPS_ENDPOINT_REQUIRED',
      'security',
      false,
    );
  }
  const port = url.port ? Number(url.port) : 443;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new AiProviderClientError(
      'AI_PROVIDER_ENDPOINT_PORT_INVALID',
      'security',
      false,
    );
  }
}

function normalizeHostname(value: string): string {
  const normalized = value
    .replace(/^\[|\]$/g, '')
    .trim()
    .toLowerCase();
  if (!normalized || normalized.length > 253 || normalized.includes('%')) {
    throw new AiProviderClientError(
      'AI_PROVIDER_HOSTNAME_INVALID',
      'security',
      false,
    );
  }
  return normalized.replace(/\.$/, '');
}

function assertSafeHostname(hostname: string): void {
  const blockedNames = new Set([
    'localhost',
    'localhost.localdomain',
    'metadata',
    'metadata.google.internal',
    'instance-data',
  ]);
  const blockedSuffixes = [
    '.localhost',
    '.local',
    '.internal',
    '.home.arpa',
    '.invalid',
    '.test',
  ];
  if (
    blockedNames.has(hostname) ||
    blockedSuffixes.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new AiProviderClientError(
      'AI_PROVIDER_SSRF_TARGET_BLOCKED',
      'security',
      false,
    );
  }
}

function deduplicateAddresses(
  addresses: AiProviderDnsAddress[],
): AiProviderDnsAddress[] {
  const seen = new Set<string>();
  const output: AiProviderDnsAddress[] = [];
  for (const item of addresses) {
    const address = String(item?.address ?? '')
      .trim()
      .toLowerCase();
    const detected = isIP(address);
    if (!detected || (item.family !== 4 && item.family !== 6)) {
      throw new AiProviderClientError(
        'AI_PROVIDER_DNS_RESPONSE_INVALID',
        'security',
        false,
      );
    }
    const family = detected === 6 ? 6 : 4;
    if (family !== item.family) {
      throw new AiProviderClientError(
        'AI_PROVIDER_DNS_RESPONSE_INVALID',
        'security',
        false,
      );
    }
    const key = `${family}:${address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({ address, family });
  }
  return output;
}

function assertPublicAddress(item: AiProviderDnsAddress): void {
  const publicAddress =
    item.family === 4 ? isPublicIpv4(item.address) : isPublicIpv6(item.address);
  if (!publicAddress) {
    throw new AiProviderClientError(
      'AI_PROVIDER_SSRF_TARGET_BLOCKED',
      'security',
      false,
    );
  }
}

function isPublicIpv4(value: string): boolean {
  const parts = parseIpv4(value);
  if (!parts) return false;
  const [first, second, third] = parts;
  if (first === 0 || first === 10 || first === 127) return false;
  if (first === 100 && second >= 64 && second <= 127) return false;
  if (first === 169 && second === 254) return false;
  if (first === 172 && second >= 16 && second <= 31) return false;
  if (first === 192 && second === 0 && third === 0) return false;
  if (first === 192 && second === 0 && third === 2) return false;
  if (first === 192 && second === 88 && third === 99) return false;
  if (first === 192 && second === 168) return false;
  if (first === 198 && (second === 18 || second === 19)) return false;
  if (first === 198 && second === 51 && third === 100) return false;
  if (first === 203 && second === 0 && third === 113) return false;
  if (first >= 224) return false;
  if (value === '168.63.129.16' || value === '100.100.100.200') return false;
  return true;
}

function parseIpv4(value: string): [number, number, number, number] | null {
  const segments = value.split('.');
  if (segments.length !== 4) return null;
  const output = segments.map((segment) => {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(segment)) return Number.NaN;
    return Number(segment);
  });
  if (output.some((item) => !Number.isInteger(item) || item > 255)) {
    return null;
  }
  return output as [number, number, number, number];
}

function isPublicIpv6(value: string): boolean {
  const words = parseIpv6(value);
  if (!words) return false;

  const mappedPrefix = words.slice(0, 5).every((word) => word === 0);
  if (mappedPrefix && words[5] === 0xffff) {
    const embedded = `${words[6] >> 8}.${words[6] & 255}.${words[7] >> 8}.${words[7] & 255}`;
    return isPublicIpv4(embedded);
  }
  if (words.slice(0, 6).every((word) => word === 0)) return false;

  const isWellKnownNat64 =
    words[0] === 0x64 &&
    words[1] === 0xff9b &&
    words.slice(2, 6).every((word) => word === 0);
  const isLocalNat64 =
    words[0] === 0x64 && words[1] === 0xff9b && words[2] === 1;
  if (isWellKnownNat64 || isLocalNat64) return false;

  if ((words[0] & 0xe000) !== 0x2000) return false;
  if (words[0] === 0x2001 && words[1] === 0x0db8) return false;
  if (words[0] === 0x2001 && words[1] < 0x0200) return false;
  if (words[0] === 0x2001 && (words[1] & 0xfff0) === 0x0010) {
    return false;
  }
  if (words[0] === 0x2001 && (words[1] & 0xfff0) === 0x0020) {
    return false;
  }
  if (words[0] === 0x3fff && (words[1] & 0xf000) === 0) return false;
  if (words[0] === 0x2002 || words[0] === 0x3ffe) return false;
  return true;
}

function parseIpv6(value: string): number[] | null {
  let normalized = value.toLowerCase();
  if (normalized.includes('%')) return null;
  if (normalized.includes('.')) {
    const separator = normalized.lastIndexOf(':');
    if (separator < 0) return null;
    const ipv4 = parseIpv4(normalized.slice(separator + 1));
    if (!ipv4) return null;
    const high = (ipv4[0] << 8) | ipv4[1];
    const low = (ipv4[2] << 8) | ipv4[3];
    normalized = `${normalized.slice(0, separator)}:${high.toString(16)}:${low.toString(16)}`;
  }
  if ((normalized.match(/::/g) ?? []).length > 1) return null;
  const [leftRaw, rightRaw] = normalized.split('::');
  const left = leftRaw ? leftRaw.split(':') : [];
  const right = rightRaw ? rightRaw.split(':') : [];
  if ([...left, ...right].some((segment) => !/^[0-9a-f]{1,4}$/.test(segment))) {
    return null;
  }
  const missing = 8 - left.length - right.length;
  if (
    missing < 0 ||
    (!normalized.includes('::') && missing !== 0) ||
    (normalized.includes('::') && missing < 1)
  ) {
    return null;
  }
  return [
    ...left.map((segment) => Number.parseInt(segment, 16)),
    ...Array<number>(missing).fill(0),
    ...right.map((segment) => Number.parseInt(segment, 16)),
  ];
}
