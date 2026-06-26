export const appConfig = {
  name: '三青漆BI API',
  version: '0.1.0',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/sanqingqi_bi',
};