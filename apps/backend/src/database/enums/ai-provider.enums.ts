export enum AiProviderType {
  OPENAI_COMPATIBLE = 'openai_compatible',
}

export enum AiProviderAuthType {
  BEARER = 'bearer',
  API_KEY_HEADER = 'api_key_header',
}

export enum AiProviderStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

export enum AiProviderHealthStatus {
  UNTESTED = 'untested',
  HEALTHY = 'healthy',
  UNHEALTHY = 'unhealthy',
}

export enum AiProviderSecretStatus {
  ACTIVE = 'active',
  RETIRED = 'retired',
}

export enum AiProviderRequestStatus {
  SUCCESS = 'success',
  ERROR = 'error',
}
