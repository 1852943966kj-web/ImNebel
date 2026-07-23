export const appConfig = {
  name: '三青漆BI API',
  version: '0.1.0',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/sanqingqi_bi',
  analysisCache: {
    maxFields: positiveInt(process.env.ANALYSIS_CACHE_MAX_FIELDS, 64),
    maxEstimatedRows: positiveInt(process.env.ANALYSIS_CACHE_MAX_ROWS, 1_000_000),
    maxEstimatedBytes: positiveInt(process.env.ANALYSIS_CACHE_MAX_BYTES, 256 * 1024 * 1024),
    buildBudgetMs: positiveInt(process.env.ANALYSIS_CACHE_BUILD_BUDGET_MS, 8_000),
    ttlMs: positiveInt(process.env.ANALYSIS_CACHE_TTL_MS, 5 * 60 * 1000),
    maxEntries: positiveInt(process.env.ANALYSIS_CACHE_MAX_ENTRIES, 8),
  },
};

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}
