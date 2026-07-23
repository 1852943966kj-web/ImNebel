import assert from 'node:assert/strict';
import pg from 'pg';

const { Client } = pg;
const action = process.argv[2];
const sourceUrl = process.env.DATABASE_URL;
const databaseName = process.env.PRODUCT_UI_TEST_DATABASE_NAME;

assert.ok(['create', 'drop'].includes(action), 'usage: node scripts/product_ui_test_database.mjs <create|drop>');
assert.ok(sourceUrl, 'DATABASE_URL is required');
assert.match(databaseName || '', /^product_ui_test_[a-z0-9_]+$/, 'unsafe product UI test database name');

const source = new URL(sourceUrl);
const sourceDatabase = source.pathname.replace(/^\//, '');
assert.ok(sourceDatabase && !sourceDatabase.startsWith('product_ui_test_'), 'source database must not be a test database');

const maintenanceUrl = new URL(sourceUrl);
maintenanceUrl.pathname = '/postgres';
const client = new Client({ connectionString: maintenanceUrl.toString() });
const identifier = `"${databaseName}"`;

await client.connect();
try {
  await client.query(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [databaseName],
  );
  await client.query(`DROP DATABASE IF EXISTS ${identifier}`);
  if (action === 'create') {
    assert.match(sourceDatabase, /^[A-Za-z0-9_]+$/, 'unsafe source database name');
    await client.query(`CREATE DATABASE ${identifier} TEMPLATE "${sourceDatabase}"`);
  }
  process.stdout.write(`${JSON.stringify({ action, databaseName, ok: true })}\n`);
} finally {
  await client.end();
}
