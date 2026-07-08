import {
  DEFAULT_DEVELOPMENT_JWT_SECRET,
  LEGACY_DEFAULT_JWT_SECRET,
  resolveJwtSecret,
} from './jwt-secret';

function createConfig(values: Record<string, string | undefined>) {
  return {
    get: jest.fn((key: string) => values[key]),
  };
}

describe('resolveJwtSecret', () => {
  it('uses a configured non-empty JWT_SECRET', () => {
    const secret = resolveJwtSecret(
      createConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'strong-secret-from-env',
      }) as any,
    );

    expect(secret).toBe('strong-secret-from-env');
  });

  it('rejects missing JWT_SECRET in production', () => {
    expect(() =>
      resolveJwtSecret(
        createConfig({
          NODE_ENV: 'production',
          JWT_SECRET: '',
        }) as any,
      ),
    ).toThrow('生产环境必须配置 JWT_SECRET');
  });

  it('rejects the old fixed JWT_SECRET in production', () => {
    expect(() =>
      resolveJwtSecret(
        createConfig({
          NODE_ENV: 'production',
          JWT_SECRET: LEGACY_DEFAULT_JWT_SECRET,
        }) as any,
      ),
    ).toThrow('不能使用内置默认 JWT_SECRET');
  });

  it('uses a development-only fallback outside production', () => {
    const secret = resolveJwtSecret(
      createConfig({
        NODE_ENV: 'test',
        JWT_SECRET: '',
      }) as any,
    );

    expect(secret).toBe(DEFAULT_DEVELOPMENT_JWT_SECRET);
  });
});
