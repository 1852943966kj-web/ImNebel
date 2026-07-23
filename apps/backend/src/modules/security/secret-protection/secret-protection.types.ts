export const SECRET_ENVELOPE_FORMAT = 'bi.secret.v1' as const;
export const SECRET_ENVELOPE_ALGORITHM = 'A256GCM' as const;
export const REDACTED_SECRET_VALUE = '******';

const SENSITIVE_PROPERTY_NAMES = new Set([
  'password',
  'pwd',
  'token',
  'secret',
  'apikey',
  'api_key',
  'accesskey',
  'access_key',
  'secretkey',
  'secret_key',
  'clientsecret',
  'client_secret',
  'authorization',
  'cookie',
  'privatekey',
  'private_key',
  'credential',
  'credentials',
  'auth',
  'connectionstring',
  'connection_string',
  'connectionurl',
  'connection_url',
  'databaseurl',
  'database_url',
  'dsn',
]);

export type SecretValueEncoding = 'string' | 'json';

export type SecretEnvelopePayload = {
  format: typeof SECRET_ENVELOPE_FORMAT;
  algorithm: typeof SECRET_ENVELOPE_ALGORITHM;
  keyProvider: string;
  keyVersion: string;
  nonce: string;
  ciphertext: string;
  authTag: string;
  valueEncoding: SecretValueEncoding;
  wrappedKey?: string;
};

export type SecretEnvelope = {
  __biSecret: SecretEnvelopePayload;
};

export function isSensitivePropertyName(value: unknown): boolean {
  return SENSITIVE_PROPERTY_NAMES.has(
    safePrimitiveString(value).trim().toLowerCase(),
  );
}

export function isSecretEnvelope(value: unknown): value is SecretEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payload = (value as Record<string, unknown>).__biSecret;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return false;
  const record = payload as Record<string, unknown>;
  return (
    record.format === SECRET_ENVELOPE_FORMAT &&
    record.algorithm === SECRET_ENVELOPE_ALGORITHM &&
    typeof record.keyProvider === 'string' &&
    typeof record.keyVersion === 'string' &&
    typeof record.nonce === 'string' &&
    typeof record.ciphertext === 'string' &&
    typeof record.authTag === 'string' &&
    (record.valueEncoding === 'string' || record.valueEncoding === 'json') &&
    (record.wrappedKey === undefined || typeof record.wrappedKey === 'string')
  );
}

export function hasProtectedOrSensitiveValues(value: unknown): boolean {
  if (isSecretEnvelope(value)) return true;
  if (Array.isArray(value)) return value.some(hasProtectedOrSensitiveValues);
  if (!value || typeof value !== 'object' || value instanceof Date)
    return false;
  return Object.entries(value as Record<string, unknown>).some(
    ([key, item]) =>
      (isSensitivePropertyName(key) && isNonEmptySecretValue(item)) ||
      hasProtectedOrSensitiveValues(item),
  );
}

export function redactSensitiveValues<T>(value: T): T {
  return redactSensitiveValue(value) as T;
}

function redactSensitiveValue(value: unknown): unknown {
  if (isSecretEnvelope(value)) return REDACTED_SECRET_VALUE;
  if (Array.isArray(value))
    return value.map((item) => redactSensitiveValue(item));
  if (typeof value === 'string') return redactSensitiveText(value);
  if (!value || typeof value !== 'object' || value instanceof Date)
    return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      isSensitivePropertyName(key) && isNonEmptySecretValue(item)
        ? REDACTED_SECRET_VALUE
        : redactSensitiveValue(item),
    ]),
  );
}

export function collectPlaintextSecretValues(value: unknown): string[] {
  const values = new Set<string>();
  collectPlaintextSecrets(value, values);
  return [...values].sort((left, right) => right.length - left.length);
}

export function redactSensitiveText(
  value: unknown,
  exactSecrets: unknown[] = [],
): string {
  let output = safePrimitiveString(value);
  const secrets = [
    ...new Set(
      exactSecrets
        .map((secret) => safePrimitiveString(secret))
        .filter((secret) => secret.length >= 3),
    ),
  ].sort((left, right) => right.length - left.length);

  for (const secret of secrets) {
    output = output.replace(
      new RegExp(escapeRegExp(secret), 'g'),
      REDACTED_SECRET_VALUE,
    );
  }

  output = output
    .replace(
      /([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)([^@\s/]+)(@)/gi,
      `$1${REDACTED_SECRET_VALUE}$3`,
    )
    .replace(
      /(\bauthorization\s*:\s*(?:bearer|basic)\s+)([^\s,;]+)/gi,
      `$1${REDACTED_SECRET_VALUE}`,
    )
    .replace(
      /(\b(?:password|pwd|token|secret|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key)\b\s*[:=]\s*)([^\s,;&]+)/gi,
      `$1${REDACTED_SECRET_VALUE}`,
    );
  return output;
}

function collectPlaintextSecrets(value: unknown, output: Set<string>): void {
  if (isSecretEnvelope(value)) return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectPlaintextSecrets(item, output));
    return;
  }
  if (!value || typeof value !== 'object' || value instanceof Date) return;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (
      isSensitivePropertyName(key) &&
      isNonEmptySecretValue(item) &&
      !isSecretEnvelope(item)
    ) {
      if (typeof item === 'string') output.add(item);
      else if (typeof item !== 'object') {
        const serialized = safePrimitiveString(item);
        if (serialized) output.add(serialized);
      }
    }
    collectPlaintextSecrets(item, output);
  }
}

function isNonEmptySecretValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object' && !isSecretEnvelope(value)) {
    return Object.keys(value).length > 0;
  }
  return true;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safePrimitiveString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return `${value}`;
  }
  return '';
}
