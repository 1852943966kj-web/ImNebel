import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  SECRET_KEY_PROVIDER,
  SecretConfigurationError,
} from './secret-key.provider';
import type {
  SecretDataKeyContext,
  SecretKeyProvider,
} from './secret-key.provider';
import {
  isSecretEnvelope,
  isSensitivePropertyName,
  SecretEnvelope,
  SecretEnvelopePayload,
  SECRET_ENVELOPE_ALGORITHM,
  SECRET_ENVELOPE_FORMAT,
  SecretValueEncoding,
} from './secret-protection.types';

export type SecretProtectionContext = {
  scope: string;
};

export type SecretMigrationResult<T> = {
  value: T;
  changed: boolean;
  encryptedCount: number;
  rotatedCount: number;
};

export class SecretPlaintextError extends Error {
  constructor() {
    super('检测到未迁移的明文密钥，请先运行密钥迁移工具');
    this.name = 'SecretPlaintextError';
  }
}

export class SecretIntegrityError extends Error {
  constructor() {
    super('加密密钥完整性校验失败');
    this.name = 'SecretIntegrityError';
  }
}

@Injectable()
export class SecretProtectionService {
  constructor(
    @Inject(SECRET_KEY_PROVIDER)
    private readonly keyProvider: SecretKeyProvider,
  ) {}

  async protectSensitiveValues<T>(
    value: T,
    context: SecretProtectionContext,
  ): Promise<T> {
    const scope = normalizeScope(context?.scope);
    return this.protectValue(value, scope, '$', false) as Promise<T>;
  }

  async revealSensitiveValues<T>(
    value: T,
    context: SecretProtectionContext,
  ): Promise<T> {
    const scope = normalizeScope(context?.scope);
    return this.revealValue(value, scope, '$') as Promise<T>;
  }

  async migrateSensitiveValues<T>(
    value: T,
    context: SecretProtectionContext,
  ): Promise<SecretMigrationResult<T>> {
    const scope = normalizeScope(context?.scope);
    const stats = { encryptedCount: 0, rotatedCount: 0 };
    const nextValue = await this.migrateValue(value, scope, '$', false, stats);
    return {
      value: nextValue as T,
      changed: stats.encryptedCount > 0 || stats.rotatedCount > 0,
      encryptedCount: stats.encryptedCount,
      rotatedCount: stats.rotatedCount,
    };
  }

  private async protectValue(
    value: unknown,
    scope: string,
    path: string,
    sensitive: boolean,
  ): Promise<unknown> {
    if (isSecretEnvelope(value)) return value;
    if (sensitive && isNonEmptySecretValue(value))
      return this.encryptValue(value, scope, path);
    if (Array.isArray(value)) {
      return Promise.all(
        value.map((item, index) =>
          this.protectValue(item, scope, `${path}[${index}]`, false),
        ),
      );
    }
    if (!value || typeof value !== 'object' || value instanceof Date)
      return value;
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(
        async ([key, item]) =>
          [
            key,
            await this.protectValue(
              item,
              scope,
              appendPath(path, key),
              isSensitivePropertyName(key),
            ),
          ] as const,
      ),
    );
    return Object.fromEntries(entries);
  }

  private async revealValue(
    value: unknown,
    scope: string,
    path: string,
  ): Promise<unknown> {
    if (isSecretEnvelope(value))
      return this.decryptEnvelope(value, scope, path);
    if (Array.isArray(value)) {
      return Promise.all(
        value.map((item, index) =>
          this.revealValue(item, scope, `${path}[${index}]`),
        ),
      );
    }
    if (!value || typeof value !== 'object' || value instanceof Date)
      return value;
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(
        async ([key, item]) => {
          if (
            isSensitivePropertyName(key) &&
            isNonEmptySecretValue(item) &&
            !isSecretEnvelope(item)
          ) {
            throw new SecretPlaintextError();
          }
          return [
            key,
            await this.revealValue(item, scope, appendPath(path, key)),
          ] as const;
        },
      ),
    );
    return Object.fromEntries(entries);
  }

  private async migrateValue(
    value: unknown,
    scope: string,
    path: string,
    sensitive: boolean,
    stats: { encryptedCount: number; rotatedCount: number },
  ): Promise<unknown> {
    if (isSecretEnvelope(value)) {
      const active = this.keyProvider.getActiveDescriptor();
      const plaintext = await this.decryptEnvelope(value, scope, path);
      const payload = value.__biSecret;
      if (
        payload.keyProvider === active.keyProvider &&
        payload.keyVersion === active.keyVersion
      )
        return value;
      stats.rotatedCount += 1;
      return this.encryptValue(plaintext, scope, path);
    }
    if (sensitive && isNonEmptySecretValue(value)) {
      stats.encryptedCount += 1;
      return this.encryptValue(value, scope, path);
    }
    if (Array.isArray(value)) {
      return Promise.all(
        value.map((item, index) =>
          this.migrateValue(item, scope, `${path}[${index}]`, false, stats),
        ),
      );
    }
    if (!value || typeof value !== 'object' || value instanceof Date)
      return value;
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(
        async ([key, item]) =>
          [
            key,
            await this.migrateValue(
              item,
              scope,
              appendPath(path, key),
              isSensitivePropertyName(key),
              stats,
            ),
          ] as const,
      ),
    );
    return Object.fromEntries(entries);
  }

  private async encryptValue(
    value: unknown,
    scope: string,
    path: string,
  ): Promise<SecretEnvelope> {
    const { serialized, valueEncoding } = serializeSecretValue(value);
    const keyContext = this.keyContext(scope, path);
    const created = await this.keyProvider.createDataKey(keyContext);
    const key = validateDataKey(created.plaintextKey);
    const nonce = randomBytes(12);
    try {
      const cipher = createCipheriv('aes-256-gcm', key, nonce, {
        authTagLength: 16,
      });
      cipher.setAAD(
        this.additionalAuthenticatedData(
          scope,
          path,
          created.keyProvider,
          created.keyVersion,
        ),
      );
      const ciphertext = Buffer.concat([
        cipher.update(serialized, 'utf8'),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      return {
        __biSecret: {
          format: SECRET_ENVELOPE_FORMAT,
          algorithm: SECRET_ENVELOPE_ALGORITHM,
          keyProvider: created.keyProvider,
          keyVersion: created.keyVersion,
          nonce: nonce.toString('base64'),
          ciphertext: ciphertext.toString('base64'),
          authTag: authTag.toString('base64'),
          valueEncoding,
          ...(created.wrappedKey ? { wrappedKey: created.wrappedKey } : {}),
        },
      };
    } finally {
      key.fill(0);
    }
  }

  private async decryptEnvelope(
    value: SecretEnvelope,
    scope: string,
    path: string,
  ): Promise<unknown> {
    const payload = validateEnvelopePayload(value.__biSecret);
    const keyContext = this.keyContext(scope, path);
    const key = validateDataKey(
      await this.keyProvider.resolveDataKey(
        {
          keyProvider: payload.keyProvider,
          keyVersion: payload.keyVersion,
          wrappedKey: payload.wrappedKey,
        },
        keyContext,
      ),
    );
    try {
      const nonce = decodeBase64(payload.nonce, 12);
      const authTag = decodeBase64(payload.authTag, 16);
      const ciphertext = decodeBase64(payload.ciphertext);
      const decipher = createDecipheriv('aes-256-gcm', key, nonce, {
        authTagLength: 16,
      });
      decipher.setAAD(
        this.additionalAuthenticatedData(
          scope,
          path,
          payload.keyProvider,
          payload.keyVersion,
        ),
      );
      decipher.setAuthTag(authTag);
      const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
      return deserializeSecretValue(plaintext, payload.valueEncoding);
    } catch (error) {
      if (error instanceof SecretConfigurationError) throw error;
      throw new SecretIntegrityError();
    } finally {
      key.fill(0);
    }
  }

  private keyContext(scope: string, path: string): SecretDataKeyContext {
    return { scope, path, format: SECRET_ENVELOPE_FORMAT };
  }

  private additionalAuthenticatedData(
    scope: string,
    path: string,
    keyProvider: string,
    keyVersion: string,
  ): Buffer {
    return Buffer.from(
      [
        SECRET_ENVELOPE_FORMAT,
        SECRET_ENVELOPE_ALGORITHM,
        keyProvider,
        keyVersion,
        scope,
        path,
      ].join('|'),
      'utf8',
    );
  }
}

function normalizeScope(value: unknown): string {
  if (typeof value !== 'string') {
    throw new SecretConfigurationError('密钥加密作用域无效');
  }
  const scope = value.trim();
  if (!scope || scope.length > 256 || /[\r\n|]/.test(scope)) {
    throw new SecretConfigurationError('密钥加密作用域无效');
  }
  return scope;
}

function appendPath(path: string, key: string): string {
  const escaped = [...key]
    .map((character) =>
      '.[]\\'.includes(character) ? `\\${character}` : character,
    )
    .join('');
  return `${path}.${escaped}`;
}

function serializeSecretValue(value: unknown): {
  serialized: string;
  valueEncoding: SecretValueEncoding;
} {
  if (typeof value === 'string')
    return { serialized: value, valueEncoding: 'string' };
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new SecretConfigurationError('敏感值必须可序列化');
  }
  return { serialized, valueEncoding: 'json' };
}

function deserializeSecretValue(
  value: string,
  encoding: SecretValueEncoding,
): unknown {
  if (encoding === 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new SecretIntegrityError();
  }
}

function validateDataKey(value: Buffer): Buffer {
  if (!Buffer.isBuffer(value) || value.length !== 32) {
    if (Buffer.isBuffer(value)) value.fill(0);
    throw new SecretConfigurationError('数据密钥必须为 32 字节');
  }
  return value;
}

function validateEnvelopePayload(
  payload: SecretEnvelopePayload,
): SecretEnvelopePayload {
  if (!isSecretEnvelope({ __biSecret: payload }))
    throw new SecretIntegrityError();
  if (!payload.keyProvider || !payload.keyVersion)
    throw new SecretIntegrityError();
  return payload;
}

function decodeBase64(value: string, expectedLength?: number): Buffer {
  const normalized = value.trim();
  if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized))
    throw new SecretIntegrityError();
  const decoded = Buffer.from(normalized, 'base64');
  if (expectedLength !== undefined && decoded.length !== expectedLength)
    throw new SecretIntegrityError();
  return decoded;
}

function isNonEmptySecretValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object' && !isSecretEnvelope(value)) {
    return Object.keys(value).length > 0;
  }
  return true;
}
