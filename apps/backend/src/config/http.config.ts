const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
];

function parseOrigins(value: string | undefined) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getCorsOptions() {
  const origins = parseOrigins(process.env.CORS_ORIGINS);
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    if (!origins.length || origins.includes('*')) {
      throw new Error('生产环境必须通过 CORS_ORIGINS 配置明确的 CORS 白名单');
    }
    return { origin: origins, credentials: true };
  }

  return { origin: origins.length ? origins : DEFAULT_DEV_CORS_ORIGINS, credentials: true };
}

export function getGlobalValidationPipeOptions() {
  return {
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  };
}
