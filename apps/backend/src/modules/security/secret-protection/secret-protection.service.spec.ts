import {
  EnvironmentSecretKeyProvider,
  KeyringSecretKeyProvider,
  KmsEnvelopeSecretKeyProvider,
  SecretConfigurationError,
} from './secret-key.provider';
import {
  isSecretEnvelope,
  redactSensitiveText,
  redactSensitiveValues,
} from './secret-protection.types';
import {
  SecretIntegrityError,
  SecretPlaintextError,
  SecretProtectionService,
} from './secret-protection.service';

describe('SecretProtectionService', () => {
  const context = { scope: 'data-source:pg_sales' };
  const key = (byte: number) => Buffer.alloc(32, byte);

  function createService(
    activeVersion = 'v1',
    keys: Record<string, Buffer> = { v1: key(1) },
  ) {
    return new SecretProtectionService(
      new KeyringSecretKeyProvider(keys, activeVersion),
    );
  }

  it('protects nested sensitive values with versioned AES-256-GCM envelopes', async () => {
    const service = createService();
    const input = {
      host: 'db.example.com',
      username: 'reader',
      password: 'database-password',
      connectionString:
        'postgresql://reader:connection-password@db.example.com/sales',
      nested: { apiKey: 'provider-api-key', enabled: true },
    };

    const protectedValue = await service.protectSensitiveValues(input, context);

    expect(protectedValue).not.toBe(input);
    expect(protectedValue.host).toBe('db.example.com');
    expect(isSecretEnvelope(protectedValue.password)).toBe(true);
    expect(isSecretEnvelope(protectedValue.connectionString)).toBe(true);
    expect(isSecretEnvelope(protectedValue.nested.apiKey)).toBe(true);
    expect(JSON.stringify(protectedValue)).not.toContain('database-password');
    expect(JSON.stringify(protectedValue)).not.toContain('provider-api-key');
    expect(JSON.stringify(protectedValue)).not.toContain('connection-password');
    expect((protectedValue.password as any).__biSecret).toMatchObject({
      format: 'bi.secret.v1',
      algorithm: 'A256GCM',
      keyProvider: 'local-keyring',
      keyVersion: 'v1',
    });

    await expect(
      service.revealSensitiveValues(protectedValue, context),
    ).resolves.toEqual(input);
    expect(redactSensitiveValues(protectedValue)).toEqual({
      host: 'db.example.com',
      username: 'reader',
      password: '******',
      connectionString: '******',
      nested: { apiKey: '******', enabled: true },
    });
  });

  it('uses a fresh nonce when encrypting the same value twice', async () => {
    const service = createService();

    const first = await service.protectSensitiveValues(
      { password: 'same-secret' },
      context,
    );
    const second = await service.protectSensitiveValues(
      { password: 'same-secret' },
      context,
    );

    expect((first.password as any).__biSecret.nonce).not.toBe(
      (second.password as any).__biSecret.nonce,
    );
    expect((first.password as any).__biSecret.ciphertext).not.toBe(
      (second.password as any).__biSecret.ciphertext,
    );
  });

  it('binds ciphertext to its asset scope and field path', async () => {
    const service = createService();
    const protectedValue = await service.protectSensitiveValues(
      { password: 'scoped-secret' },
      context,
    );

    await expect(
      service.revealSensitiveValues(protectedValue, {
        scope: 'data-source:other',
      }),
    ).rejects.toBeInstanceOf(SecretIntegrityError);
    await expect(
      service.revealSensitiveValues(
        { token: protectedValue.password },
        context,
      ),
    ).rejects.toBeInstanceOf(SecretIntegrityError);
  });

  it('rejects tampered ciphertext without exposing secret material', async () => {
    const service = createService();
    const protectedValue = await service.protectSensitiveValues(
      { password: 'do-not-leak' },
      context,
    );
    const payload = (protectedValue.password as any).__biSecret;
    const tampered = {
      password: {
        __biSecret: {
          ...payload,
          authTag:
            payload.authTag.slice(0, -2) +
            (payload.authTag.endsWith('AA') ? 'BB' : 'AA'),
        },
      },
    };

    let caught: unknown;
    try {
      await service.revealSensitiveValues(tampered, context);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(SecretIntegrityError);
    expect(String((caught as Error).message)).not.toContain('do-not-leak');
    expect(String((caught as Error).message)).not.toContain(payload.ciphertext);
  });

  it('fails closed when a sensitive value is still stored as plaintext', async () => {
    const service = createService();

    await expect(
      service.revealSensitiveValues({ password: 'legacy-plaintext' }, context),
    ).rejects.toBeInstanceOf(SecretPlaintextError);
  });

  it('migrates plaintext and rotates old key versions idempotently', async () => {
    const oldService = createService('v1', { v1: key(1) });
    const oldProtected = await oldService.protectSensitiveValues(
      { password: 'old-secret' },
      context,
    );
    const rotatingService = createService('v2', { v1: key(1), v2: key(2) });

    const migrated = await rotatingService.migrateSensitiveValues(
      {
        password: oldProtected.password,
        nested: { apiKey: 'legacy-api-key' },
      },
      context,
    );

    expect(migrated).toMatchObject({
      changed: true,
      encryptedCount: 1,
      rotatedCount: 1,
    });
    expect((migrated.value.password as any).__biSecret.keyVersion).toBe('v2');
    expect((migrated.value.nested.apiKey as any).__biSecret.keyVersion).toBe(
      'v2',
    );
    await expect(
      rotatingService.revealSensitiveValues(migrated.value, context),
    ).resolves.toEqual({
      password: 'old-secret',
      nested: { apiKey: 'legacy-api-key' },
    });

    const secondPass = await rotatingService.migrateSensitiveValues(
      migrated.value,
      context,
    );
    expect(secondPass).toMatchObject({
      changed: false,
      encryptedCount: 0,
      rotatedCount: 0,
    });
  });

  it('fails closed for missing or malformed environment keyrings', async () => {
    const missingProvider = new EnvironmentSecretKeyProvider({
      get: () => undefined,
    } as any);
    const missingService = new SecretProtectionService(missingProvider);

    expect(() => missingProvider.assertConfigured()).toThrow(
      SecretConfigurationError,
    );
    await expect(
      missingService.protectSensitiveValues({ password: 'secret' }, context),
    ).rejects.toBeInstanceOf(SecretConfigurationError);

    const malformedProvider = new EnvironmentSecretKeyProvider({
      get: (name: string) =>
        (
          ({
            BI_SECRET_ACTIVE_VERSION: 'v1',
            BI_SECRET_KEYS: JSON.stringify({
              v1: Buffer.alloc(31, 1).toString('base64'),
            }),
          }) as Record<string, string>
        )[name],
    } as any);
    expect(() => malformedProvider.assertConfigured()).toThrow(
      SecretConfigurationError,
    );
  });

  it('refuses production startup when the environment keyring is missing', () => {
    const provider = new EnvironmentSecretKeyProvider({
      get: (name: string) => (name === 'NODE_ENV' ? 'production' : undefined),
    } as any);

    expect(() => provider.onModuleInit()).toThrow(SecretConfigurationError);
  });

  it('supports KMS envelope data keys without persisting plaintext key material', async () => {
    const plaintextDataKey = key(7);
    const wrappedDataKey = Buffer.from('kms-wrapped-data-key');
    const kmsClient = {
      generateDataKey: jest
        .fn()
        .mockResolvedValue({
          plaintextKey: plaintextDataKey,
          encryptedKey: wrappedDataKey,
        }),
      decryptDataKey: jest.fn().mockResolvedValue(plaintextDataKey),
    };
    const provider = new KmsEnvelopeSecretKeyProvider(
      kmsClient,
      'alias/bi-secrets',
      'kms-v3',
    );
    const service = new SecretProtectionService(provider);

    const protectedValue = await service.protectSensitiveValues(
      { apiKey: 'kms-secret' },
      { scope: 'ai-provider:p1' },
    );
    const payload = (protectedValue.apiKey as any).__biSecret;

    expect(payload).toMatchObject({
      keyProvider: 'kms-envelope',
      keyVersion: 'kms-v3',
      wrappedKey: wrappedDataKey.toString('base64'),
    });
    expect(JSON.stringify(protectedValue)).not.toContain(
      plaintextDataKey.toString('base64'),
    );
    await expect(
      service.revealSensitiveValues(protectedValue, {
        scope: 'ai-provider:p1',
      }),
    ).resolves.toEqual({ apiKey: 'kms-secret' });
    expect(kmsClient.generateDataKey).toHaveBeenCalledWith(
      expect.objectContaining({
        keyId: 'alias/bi-secrets',
        encryptionContext: expect.objectContaining({
          scope: 'ai-provider:p1',
          path: '$.apiKey',
        }),
      }),
    );
    expect(kmsClient.decryptDataKey).toHaveBeenCalled();
  });

  it('redacts exact secrets, credentials in URLs and authorization headers from text', () => {
    const output = redactSensitiveText(
      'password=super-secret Authorization: Bearer bearer-token postgresql://reader:db-pass@db.local/value',
      ['super-secret', 'bearer-token', 'db-pass'],
    );

    expect(output).not.toContain('super-secret');
    expect(output).not.toContain('bearer-token');
    expect(output).not.toContain('db-pass');
    expect(output).toContain('password=******');
    expect(output).toContain('Authorization: Bearer ******');
  });
});
