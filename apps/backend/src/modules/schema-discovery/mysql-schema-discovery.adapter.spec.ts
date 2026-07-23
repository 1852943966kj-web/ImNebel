jest.mock('mysql2/promise', () => ({ createConnection: jest.fn() }));

import { createConnection } from 'mysql2/promise';
import { MysqlSchemaDiscoveryAdapter } from './mysql-schema-discovery.adapter';

describe('MysqlSchemaDiscoveryAdapter', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses a read-only transaction and parameterized information_schema queries', async () => {
    const query = jest.fn(async (statement: string, _parameters?: unknown[]) => {
      if (statement.includes('information_schema.TABLES')) {
        return [[{ table_name: 'orders', table_type: 'BASE TABLE' }], []];
      }
      if (statement.includes('information_schema.COLUMNS')) {
        return [
          [
            {
              table_name: 'orders',
              column_name: 'id',
              ordinal_position: 1,
              data_type: 'bigint',
              column_type: 'bigint',
              is_nullable: 'NO',
            },
            {
              table_name: 'orders',
              column_name: 'customer_id',
              ordinal_position: 2,
              data_type: 'bigint',
              column_type: 'bigint',
              is_nullable: 'NO',
            },
          ],
          [],
        ];
      }
      if (statement.includes("CONSTRAINT_NAME = 'PRIMARY'")) {
        return [
          [
            {
              table_name: 'orders',
              constraint_name: 'PRIMARY',
              column_name: 'id',
              ordinal_position: 1,
            },
          ],
          [],
        ];
      }
      if (statement.includes('REFERENCED_TABLE_NAME IS NOT NULL')) {
        return [
          [
            {
              table_name: 'orders',
              constraint_name: 'orders_customer_fk',
              column_name: 'customer_id',
              referenced_table_name: 'customers',
              referenced_column_name: 'id',
              ordinal_position: 1,
            },
          ],
          [],
        ];
      }
      return [[], []];
    });
    const connection = { query, end: jest.fn().mockResolvedValue(undefined) };
    (createConnection as jest.Mock).mockResolvedValue(connection);

    const result = await new MysqlSchemaDiscoveryAdapter().discover({
      host: 'mysql.internal',
      port: 3306,
      database: 'sales',
      user: 'reader',
      password: 'secret',
    });

    expect(query).toHaveBeenCalledWith('START TRANSACTION READ ONLY');
    expect(query).toHaveBeenCalledWith(
      'SET SESSION MAX_EXECUTION_TIME = 10000',
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('information_schema.TABLES'),
      ['sales'],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('information_schema.COLUMNS'),
      ['sales'],
    );
    expect(query).toHaveBeenCalledWith('COMMIT');
    expect(result.tables[0]).toEqual(
      expect.objectContaining({
        schemaName: null,
        physicalTableName: 'orders',
        primaryKey: { name: 'PRIMARY', columnNames: ['id'] },
        foreignKeys: [
          expect.objectContaining({ referencedTableName: 'customers' }),
        ],
      }),
    );
    expect(connection.end).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain('sales');
  });
});
