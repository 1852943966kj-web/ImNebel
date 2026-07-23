jest.mock('pg', () => ({ Client: jest.fn() }));

import { Client } from 'pg';
import { PostgresSchemaDiscoveryAdapter } from './postgres-schema-discovery.adapter';

describe('PostgresSchemaDiscoveryAdapter', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses a read-only transaction and returns tables, columns, primary keys and foreign keys', async () => {
    const query = jest.fn(async (statement: string) => {
      if (statement.includes('information_schema.tables')) {
        return {
          rows: [
            {
              table_schema: 'public',
              table_name: 'customers',
              table_type: 'BASE TABLE',
            },
            {
              table_schema: 'public',
              table_name: 'orders',
              table_type: 'BASE TABLE',
            },
          ],
        };
      }
      if (statement.includes('information_schema.columns')) {
        return {
          rows: [
            {
              table_schema: 'public',
              table_name: 'customers',
              column_name: 'id',
              ordinal_position: 1,
              data_type: 'bigint',
              udt_name: 'int8',
              is_nullable: 'NO',
            },
            {
              table_schema: 'public',
              table_name: 'orders',
              column_name: 'id',
              ordinal_position: 1,
              data_type: 'bigint',
              udt_name: 'int8',
              is_nullable: 'NO',
            },
            {
              table_schema: 'public',
              table_name: 'orders',
              column_name: 'customer_id',
              ordinal_position: 2,
              data_type: 'bigint',
              udt_name: 'int8',
              is_nullable: 'NO',
            },
            {
              table_schema: 'public',
              table_name: 'orders',
              column_name: 'amount',
              ordinal_position: 3,
              data_type: 'numeric',
              udt_name: 'numeric',
              is_nullable: 'YES',
            },
          ],
        };
      }
      if (statement.includes("constraint_type = 'PRIMARY KEY'")) {
        return {
          rows: [
            {
              table_schema: 'public',
              table_name: 'customers',
              constraint_name: 'customers_pkey',
              column_name: 'id',
              ordinal_position: 1,
            },
            {
              table_schema: 'public',
              table_name: 'orders',
              constraint_name: 'orders_pkey',
              column_name: 'id',
              ordinal_position: 1,
            },
          ],
        };
      }
      if (statement.includes("con.contype = 'f'")) {
        return {
          rows: [
            {
              table_schema: 'public',
              table_name: 'orders',
              constraint_name: 'orders_customer_fk',
              column_name: 'customer_id',
              foreign_table_schema: 'public',
              foreign_table_name: 'customers',
              foreign_column_name: 'id',
              ordinal_position: 1,
            },
          ],
        };
      }
      return { rows: [] };
    });
    const connect = jest.fn().mockResolvedValue(undefined);
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect,
      query,
      end,
    }));

    const result = await new PostgresSchemaDiscoveryAdapter().discover({
      host: 'db.internal',
      port: 5432,
      database: 'sales',
      user: 'reader',
      password: 'secret',
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual(
      expect.arrayContaining([
        'BEGIN TRANSACTION READ ONLY',
        expect.stringContaining('SET LOCAL statement_timeout'),
        expect.stringContaining('information_schema.tables'),
        expect.stringContaining('information_schema.columns'),
        expect.stringContaining("constraint_type = 'PRIMARY KEY'"),
        expect.stringContaining("con.contype = 'f'"),
        'COMMIT',
      ]),
    );
    expect(result.tables).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          schemaName: 'public',
          physicalTableName: 'orders',
          primaryKey: { name: 'orders_pkey', columnNames: ['id'] },
          foreignKeys: [
            expect.objectContaining({
              name: 'orders_customer_fk',
              columnNames: ['customer_id'],
              referencedTableName: 'customers',
              referencedColumnNames: ['id'],
            }),
          ],
        }),
      ]),
    );
    expect(
      result.tables.find((table) => table.physicalTableName === 'orders')
        ?.columns,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          physicalColumnName: 'id',
          isPrimaryKey: true,
          normalizedType: 'integer',
        }),
        expect.objectContaining({
          physicalColumnName: 'amount',
          normalizedType: 'decimal',
        }),
      ]),
    );
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('rolls back and closes the connection when metadata discovery fails', async () => {
    const query = jest.fn(async (statement: string) => {
      if (statement.includes('information_schema.tables'))
        throw new Error('metadata failed');
      return { rows: [] };
    });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    await expect(
      new PostgresSchemaDiscoveryAdapter().discover({
        host: 'db.internal',
        port: 5432,
        database: 'sales',
        user: 'reader',
        password: 'secret',
      }),
    ).rejects.toThrow('metadata failed');

    expect(query).toHaveBeenCalledWith('ROLLBACK');
    expect(end).toHaveBeenCalledTimes(1);
  });
});
