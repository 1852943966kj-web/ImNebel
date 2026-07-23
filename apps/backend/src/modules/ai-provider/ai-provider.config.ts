import { BadRequestException } from '@nestjs/common';
import {
  AiProviderAuthType,
  AiProviderType,
} from '../../database/enums/ai-provider.enums';
import type { CreateAiProviderInput } from './ai-provider.types';

export const AI_PROVIDER_DEFAULTS = {
  apiPath: '/chat/completions',
  requestTimeoutMs: 30_000,
  maxResponseBytes: 8 * 1024 * 1024,
  requestsPerMinute: 60,
  maxConcurrency: 4,
  temperature: 0.2,
  maxOutputTokens: 8192,
} as const;

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'accept',
  'authorization',
  'api-key',
  'connection',
  'content-length',
  'content-type',
  'cookie',
  'cookie2',
  'expect',
  'forwarded',
  'host',
  'proxy-authorization',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via',
  'x-api-key',
  'x-real-ip',
]);
const SENSITIVE_HEADER_SEGMENT =
  /(?:^|-)(?:auth|authorization|cookie|credential|key|password|secret|token)(?:-|$)/;

export type NormalizedAiProviderConfig = Omit<
  CreateAiProviderInput,
  'apiKey' | 'providerType' | 'authType' | 'description' | 'customHeaders'
> & {
  description: string | null;
  providerType: AiProviderType;
  authType: AiProviderAuthType;
  authHeaderName: string | null;
  customHeaders: Record<string, string>;
};

export function normalizeAiProviderConfig(
  input: Omit<CreateAiProviderInput, 'apiKey'>,
): NormalizedAiProviderConfig {
  const requestedProviderType =
    input.providerType ?? AiProviderType.OPENAI_COMPATIBLE;
  if (requestedProviderType !== AiProviderType.OPENAI_COMPATIBLE) {
    invalid('AI_PROVIDER_TYPE_UNSUPPORTED', '仅支持 OpenAI Compatible 协议');
  }
  const providerType = requestedProviderType as AiProviderType;
  const requestedAuthType = input.authType ?? AiProviderAuthType.BEARER;
  if (
    requestedAuthType !== AiProviderAuthType.BEARER &&
    requestedAuthType !== AiProviderAuthType.API_KEY_HEADER
  ) {
    invalid('AI_PROVIDER_AUTH_TYPE_INVALID', 'AI Provider 认证方式无效');
  }
  const authType = requestedAuthType as AiProviderAuthType;
  const authHeaderName = normalizeAuthHeader(authType, input.authHeaderName);
  return {
    providerCode: normalizeCode(input.providerCode),
    providerName: normalizeText(
      input.providerName,
      128,
      'AI_PROVIDER_NAME_INVALID',
      'AI Provider 名称无效',
    ),
    description: normalizeNullableText(
      input.description,
      512,
      'AI_PROVIDER_DESCRIPTION_INVALID',
      'AI Provider 说明无效',
    ),
    providerType,
    baseUrl: normalizeBaseUrl(input.baseUrl),
    apiPath: normalizeApiPath(input.apiPath ?? AI_PROVIDER_DEFAULTS.apiPath),
    defaultModel: normalizeText(
      input.defaultModel,
      128,
      'AI_PROVIDER_MODEL_INVALID',
      'AI Provider 模型名称无效',
    ),
    authType,
    authHeaderName,
    customHeaders: normalizeCustomHeaders(input.customHeaders ?? {}),
    requestTimeoutMs: boundedInteger(
      input.requestTimeoutMs ?? AI_PROVIDER_DEFAULTS.requestTimeoutMs,
      1000,
      120_000,
      'AI_PROVIDER_TIMEOUT_INVALID',
    ),
    maxResponseBytes: boundedInteger(
      input.maxResponseBytes ?? AI_PROVIDER_DEFAULTS.maxResponseBytes,
      1024,
      16 * 1024 * 1024,
      'AI_PROVIDER_RESPONSE_LIMIT_INVALID',
    ),
    requestsPerMinute: boundedInteger(
      input.requestsPerMinute ?? AI_PROVIDER_DEFAULTS.requestsPerMinute,
      1,
      10_000,
      'AI_PROVIDER_RATE_LIMIT_INVALID',
    ),
    maxConcurrency: boundedInteger(
      input.maxConcurrency ?? AI_PROVIDER_DEFAULTS.maxConcurrency,
      1,
      100,
      'AI_PROVIDER_CONCURRENCY_INVALID',
    ),
    temperature: boundedNumber(
      input.temperature ?? AI_PROVIDER_DEFAULTS.temperature,
      0,
      2,
      'AI_PROVIDER_TEMPERATURE_INVALID',
    ),
    maxOutputTokens: boundedInteger(
      input.maxOutputTokens ?? AI_PROVIDER_DEFAULTS.maxOutputTokens,
      1,
      65_536,
      'AI_PROVIDER_TOKEN_LIMIT_INVALID',
    ),
  };
}

export function normalizeAiProviderApiKey(value: unknown): string {
  if (typeof value !== 'string') {
    invalid('AI_PROVIDER_API_KEY_INVALID', 'API Key 不能为空');
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > 8192 || /[\r\n\0]/.test(normalized)) {
    invalid('AI_PROVIDER_API_KEY_INVALID', 'API Key 格式无效');
  }
  return normalized;
}

export function buildAiProviderEndpoint(baseUrl: string, apiPath: string): URL {
  const base = new URL(normalizeBaseUrl(baseUrl));
  const path = normalizeApiPath(apiPath);
  const basePath = base.pathname.replace(/\/+$/, '');
  base.pathname = `${basePath}${path}` || '/';
  base.search = '';
  base.hash = '';
  return base;
}

export function normalizeCustomHeaders(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) {
    invalid('AI_PROVIDER_HEADERS_INVALID', '自定义请求头必须是对象');
  }
  const entries = Object.entries(value);
  if (entries.length > 16) {
    invalid('AI_PROVIDER_HEADERS_LIMIT_EXCEEDED', '自定义请求头数量超限');
  }
  const normalized: Record<string, string> = {};
  let totalLength = 0;
  for (const [rawName, rawValue] of entries) {
    const name = rawName.trim().toLowerCase();
    if (
      !/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name) ||
      FORBIDDEN_CUSTOM_HEADERS.has(name) ||
      SENSITIVE_HEADER_SEGMENT.test(name) ||
      name.startsWith('proxy-') ||
      name.startsWith('sec-') ||
      name.startsWith('x-forwarded-')
    ) {
      invalid(
        'AI_PROVIDER_SENSITIVE_HEADER_FORBIDDEN',
        '自定义请求头包含禁止字段',
      );
    }
    if (
      typeof rawValue !== 'string' ||
      rawValue.length === 0 ||
      rawValue.length > 1024 ||
      hasInvalidHeaderValueCharacter(rawValue)
    ) {
      invalid('AI_PROVIDER_HEADER_VALUE_INVALID', '自定义请求头值无效');
    }
    totalLength += name.length + rawValue.length;
    if (totalLength > 8192) {
      invalid('AI_PROVIDER_HEADERS_LIMIT_EXCEEDED', '自定义请求头总大小超限');
    }
    normalized[name] = rawValue;
  }
  return normalized;
}

function normalizeCode(value: unknown): string {
  if (typeof value !== 'string') {
    invalid('AI_PROVIDER_CODE_INVALID', 'AI Provider 编码无效');
  }
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(normalized)) {
    invalid('AI_PROVIDER_CODE_INVALID', 'AI Provider 编码无效');
  }
  return normalized;
}

function normalizeBaseUrl(value: unknown): string {
  const raw = normalizeText(
    value,
    2048,
    'AI_PROVIDER_BASE_URL_INVALID',
    'AI Provider Base URL 无效',
  );
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    invalid('AI_PROVIDER_BASE_URL_INVALID', 'AI Provider Base URL 无效');
  }
  if (
    parsed!.protocol !== 'https:' ||
    !parsed!.hostname ||
    parsed!.username ||
    parsed!.password ||
    parsed!.search ||
    parsed!.hash
  ) {
    invalid(
      'AI_PROVIDER_HTTPS_REQUIRED',
      'AI Provider Base URL 必须使用无凭据的 HTTPS 地址',
    );
  }
  parsed!.pathname = parsed!.pathname.replace(/\/+$/, '') || '/';
  return parsed!.toString().replace(/\/$/, '');
}

function normalizeApiPath(value: unknown): string {
  const path = normalizeText(
    value,
    512,
    'AI_PROVIDER_API_PATH_INVALID',
    'AI Provider API Path 无效',
  );
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    /[?#\\]/.test(path) ||
    /%(?:2f|5c)/i.test(path)
  ) {
    invalid('AI_PROVIDER_API_PATH_INVALID', 'AI Provider API Path 无效');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    invalid('AI_PROVIDER_API_PATH_INVALID', 'AI Provider API Path 无效');
  }
  if (decoded!.split('/').some((segment) => segment === '..')) {
    invalid('AI_PROVIDER_API_PATH_INVALID', 'AI Provider API Path 无效');
  }
  return path.replace(/\/{2,}/g, '/');
}

function normalizeAuthHeader(
  authType: AiProviderAuthType,
  value: unknown,
): string | null {
  if (authType === AiProviderAuthType.BEARER) {
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== 'string' || value.trim())
    ) {
      invalid(
        'AI_PROVIDER_AUTH_HEADER_INVALID',
        'Bearer 认证不能配置密钥请求头',
      );
    }
    return null;
  }
  if (typeof value !== 'string') {
    invalid('AI_PROVIDER_AUTH_HEADER_INVALID', '密钥请求头无效');
  }
  const normalized = value.trim().toLowerCase();
  if (!['api-key', 'x-api-key'].includes(normalized)) {
    invalid(
      'AI_PROVIDER_AUTH_HEADER_INVALID',
      '密钥请求头只允许 api-key 或 x-api-key',
    );
  }
  return normalized;
}

function normalizeText(
  value: unknown,
  maxLength: number,
  code: string,
  message: string,
): string {
  if (typeof value !== 'string') invalid(code, message);
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maxLength ||
    /[\r\n\0]/.test(normalized)
  ) {
    invalid(code, message);
  }
  return normalized;
}

function normalizeNullableText(
  value: unknown,
  maxLength: number,
  code: string,
  message: string,
): string | null {
  if (value === undefined || value === null || value === '') return null;
  return normalizeText(value, maxLength, code, message);
}

function boundedInteger(
  value: unknown,
  minimum: number,
  maximum: number,
  code: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    invalid(code, 'AI Provider 数值配置无效');
  }
  return value;
}

function boundedNumber(
  value: unknown,
  minimum: number,
  maximum: number,
  code: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    invalid(code, 'AI Provider 数值配置无效');
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Reflect.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasInvalidHeaderValueCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return (code < 32 && code !== 9) || code === 127;
  });
}

function invalid(code: string, message: string): never {
  throw new BadRequestException({ message, data: { code } });
}
