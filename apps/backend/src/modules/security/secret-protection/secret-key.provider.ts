import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const SECRET_KEY_PROVIDER = Symbol('SECRET_KEY_PROVIDER');

export type SecretDataKeyContext = {
  scope: string;
  path: string;
  format: string;
};

export type SecretKeyDescriptor = {
  keyProvider: string;
  keyVersion: string;
};

export type CreatedSecretDataKey = SecretKeyDescriptor & {
  plaintextKey: Buffer;
  wrappedKey?: string;
};

export type StoredSecretKeyDescriptor = SecretKeyDescriptor & {
  wrappedKey?: string;
};

export interface SecretKeyProvider {
  getActiveDescriptor(): SecretKeyDescriptor;
  createDataKey(context: SecretDataKeyContext): Promise<CreatedSecretDataKey>;
  resolveDataKey(
    descriptor: StoredSecretKeyDescriptor,
    context: SecretDataKeyContext,
  ): Promise<Buffer>;
}

export class SecretConfigurationError extends Error {
  constructor(message = '密钥加密服务配置无效') {
    super(message);
    this.name = 'SecretConfigurationError';
  }
}

export class KeyringSecretKeyProvider implements SecretKeyProvider {
  readonly providerId: string;
  private readonly keys = new Map<string, Buffer>();

  constructor(
    keys: Record<string, Buffer | string>,
    private readonly activeVersion: string,
    providerId = 'local-keyring',
  ) {
    this.providerId = validateIdentifier(providerId, '密钥 Provider');
    this.activeVersion = validateIdentifier(activeVersion, '活动密钥版本');
    for (const [version, value] of Object.entries(keys)) {
      this.keys.set(
        validateIdentifier(version, '密钥版本'),
        normalizeAesKey(value),
      );
    }
    if (!this.keys.has(this.activeVersion)) {
      throw new SecretConfigurationError('活动密钥版本不可用');
    }
  }

  getActiveDescriptor(): SecretKeyDescriptor {
    return { keyProvider: this.providerId, keyVersion: this.activeVersion };
  }

  createDataKey(): Promise<CreatedSecretDataKey> {
    return Promise.resolve({
      ...this.getActiveDescriptor(),
      plaintextKey: Buffer.from(this.requireKey(this.activeVersion)),
    });
  }

  resolveDataKey(descriptor: StoredSecretKeyDescriptor): Promise<Buffer> {
    if (descriptor.keyProvider !== this.providerId) {
      return Promise.reject(
        new SecretConfigurationError('密钥 Provider 不可用'),
      );
    }
    return Promise.resolve(Buffer.from(this.requireKey(descriptor.keyVersion)));
  }

  private requireKey(version: string): Buffer {
    const key = this.keys.get(version);
    if (!key) throw new SecretConfigurationError('密钥版本不可用');
    return key;
  }
}

@Injectable()
export class EnvironmentSecretKeyProvider
  implements SecretKeyProvider, OnModuleInit
{
  private delegate?: KeyringSecretKeyProvider;

  constructor(@Optional() private readonly configService?: ConfigService) {}

  onModuleInit(): void {
    const nodeEnv = (
      this.readString('NODE_ENV') ||
      process.env.NODE_ENV ||
      'development'
    )
      .trim()
      .toLowerCase();
    if (nodeEnv === 'production') this.assertConfigured();
  }

  assertConfigured(): void {
    this.getDelegate();
  }

  getActiveDescriptor(): SecretKeyDescriptor {
    return this.getDelegate().getActiveDescriptor();
  }

  createDataKey(context: SecretDataKeyContext): Promise<CreatedSecretDataKey> {
    void context;
    return this.getDelegate().createDataKey();
  }

  resolveDataKey(
    descriptor: StoredSecretKeyDescriptor,
    context: SecretDataKeyContext,
  ): Promise<Buffer> {
    void context;
    return this.getDelegate().resolveDataKey(descriptor);
  }

  private getDelegate(): KeyringSecretKeyProvider {
    if (this.delegate) return this.delegate;
    const activeVersion = this.readString('BI_SECRET_ACTIVE_VERSION').trim();
    const serialized = this.readString('BI_SECRET_KEYS').trim();
    if (!activeVersion || !serialized) {
      throw new SecretConfigurationError(
        '必须配置 BI_SECRET_ACTIVE_VERSION 和 BI_SECRET_KEYS',
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch {
      throw new SecretConfigurationError('BI_SECRET_KEYS 必须是 JSON 对象');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new SecretConfigurationError('BI_SECRET_KEYS 必须是 JSON 对象');
    }
    this.delegate = new KeyringSecretKeyProvider(
      parsed as Record<string, string>,
      activeVersion,
    );
    return this.delegate;
  }

  private read(name: string): unknown {
    return this.configService?.get(name) ?? process.env[name];
  }

  private readString(name: string): string {
    const value = this.read(name);
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') {
      throw new SecretConfigurationError(`${name} 必须是字符串`);
    }
    return value;
  }
}

export interface KmsEnvelopeClient {
  generateDataKey(input: {
    keyId: string;
    encryptionContext: Record<string, string>;
  }): Promise<{ plaintextKey: Buffer; encryptedKey: Buffer }>;
  decryptDataKey(input: {
    encryptedKey: Buffer;
    encryptionContext: Record<string, string>;
  }): Promise<Buffer>;
}

export class KmsEnvelopeSecretKeyProvider implements SecretKeyProvider {
  readonly providerId = 'kms-envelope';

  constructor(
    private readonly client: KmsEnvelopeClient,
    private readonly keyId: string,
    private readonly keyVersion: string,
  ) {
    this.keyId = validateIdentifier(keyId, 'KMS Key ID', 256);
    this.keyVersion = validateIdentifier(keyVersion, 'KMS 密钥版本');
  }

  getActiveDescriptor(): SecretKeyDescriptor {
    return { keyProvider: this.providerId, keyVersion: this.keyVersion };
  }

  async createDataKey(
    context: SecretDataKeyContext,
  ): Promise<CreatedSecretDataKey> {
    const result = await this.client.generateDataKey({
      keyId: this.keyId,
      encryptionContext: toKmsEncryptionContext(context),
    });
    const plaintextKey = normalizeAesKey(Buffer.from(result.plaintextKey));
    if (
      !Buffer.isBuffer(result.encryptedKey) ||
      result.encryptedKey.length === 0
    ) {
      plaintextKey.fill(0);
      throw new SecretConfigurationError('KMS 未返回有效的加密数据密钥');
    }
    return {
      ...this.getActiveDescriptor(),
      plaintextKey,
      wrappedKey: Buffer.from(result.encryptedKey).toString('base64'),
    };
  }

  async resolveDataKey(
    descriptor: StoredSecretKeyDescriptor,
    context: SecretDataKeyContext,
  ): Promise<Buffer> {
    if (descriptor.keyProvider !== this.providerId || !descriptor.wrappedKey) {
      throw new SecretConfigurationError('KMS 信封密钥不可用');
    }
    const encryptedKey = decodeBase64(descriptor.wrappedKey, 'KMS 信封密钥');
    const plaintextKey = await this.client.decryptDataKey({
      encryptedKey,
      encryptionContext: toKmsEncryptionContext(context),
    });
    return normalizeAesKey(Buffer.from(plaintextKey));
  }
}

function normalizeAesKey(value: Buffer | string): Buffer {
  const key = Buffer.isBuffer(value)
    ? Buffer.from(value)
    : decodeBase64(String(value).replace(/^base64:/i, ''), 'AES 密钥');
  if (key.length !== 32) {
    key.fill(0);
    throw new SecretConfigurationError('AES-256-GCM 密钥必须为 32 字节');
  }
  return key;
}

function decodeBase64(value: string, label: string): Buffer {
  const normalized = String(value || '').trim();
  if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new SecretConfigurationError(`${label}不是有效的 Base64`);
  }
  return Buffer.from(normalized, 'base64');
}

function validateIdentifier(
  value: string,
  label: string,
  maxLength = 64,
): string {
  const normalized = String(value || '').trim();
  if (
    !normalized ||
    normalized.length > maxLength ||
    !/^[A-Za-z0-9._:/-]+$/.test(normalized)
  ) {
    throw new SecretConfigurationError(`${label}格式无效`);
  }
  return normalized;
}

function toKmsEncryptionContext(
  context: SecretDataKeyContext,
): Record<string, string> {
  return {
    scope: context.scope,
    path: context.path,
    format: context.format,
  };
}
