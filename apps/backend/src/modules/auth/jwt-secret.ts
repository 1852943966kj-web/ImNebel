import { ConfigService } from '@nestjs/config';

export const LEGACY_DEFAULT_JWT_SECRET = 'sanqingqi-bi-jwt-secret';
export const DEFAULT_DEVELOPMENT_JWT_SECRET = 'sanqingqi-bi-dev-only-jwt-secret';

type JwtSecretConfig = Pick<ConfigService, 'get'>;

export function resolveJwtSecret(configService: JwtSecretConfig) {
  const nodeEnv = String(configService.get<string>('NODE_ENV') || process.env.NODE_ENV || 'development')
    .trim()
    .toLowerCase();
  const secret = String(configService.get<string>('JWT_SECRET') || process.env.JWT_SECRET || '').trim();
  const isProduction = nodeEnv === 'production';

  if (secret && secret !== LEGACY_DEFAULT_JWT_SECRET) {
    return secret;
  }

  if (isProduction && secret === LEGACY_DEFAULT_JWT_SECRET) {
    throw new Error('不能使用内置默认 JWT_SECRET');
  }

  if (isProduction) {
    throw new Error('生产环境必须配置 JWT_SECRET');
  }

  return DEFAULT_DEVELOPMENT_JWT_SECRET;
}
