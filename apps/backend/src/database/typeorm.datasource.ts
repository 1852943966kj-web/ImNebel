import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';

config({ path: resolve(__dirname, '../../../../.env') });

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  synchronize: false,
  entities: [`${__dirname}/entities/**/*.entity.{js,ts}`],
  migrations: [`${__dirname}/migrations/[0-9]*.{js,ts}`],
});
