import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import { FileSchemaDiscoveryAdapter } from './file-schema-discovery.adapter';

describe('FileSchemaDiscoveryAdapter', () => {
  let fixtureRoot: string;

  beforeEach(() => {
    fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-discovery-'));
  });

  afterEach(() => {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  });

  it('discovers Excel sheets and types without returning sampled values or file paths', async () => {
    const filePath = path.join(fixtureRoot, 'sales.xlsx');
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['订单号', 'amount', 'paid', 'created_at'],
      ['A-1', 12.5, true, new Date('2026-01-02T00:00:00.000Z')],
      ['A-2', 20, false, new Date('2026-01-03T00:00:00.000Z')],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, '销售明细');
    XLSX.writeFile(workbook, filePath);

    const result = await new FileSchemaDiscoveryAdapter([fixtureRoot]).discover(
      {
        filePath,
        fileName: 'sales.xlsx',
      },
    );

    expect(result.tables).toHaveLength(1);
    expect(result.tables[0]).toEqual(
      expect.objectContaining({
        physicalTableName: '销售明细',
        kind: 'sheet',
        columns: expect.arrayContaining([
          expect.objectContaining({
            physicalColumnName: 'amount',
            normalizedType: 'decimal',
          }),
          expect.objectContaining({
            physicalColumnName: 'paid',
            normalizedType: 'boolean',
          }),
          expect.objectContaining({
            physicalColumnName: 'created_at',
            normalizedType: 'datetime',
          }),
        ]),
      }),
    );
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('A-1');
    expect(serialized).not.toContain(filePath);
    expect(serialized).not.toContain('sampleValue');
  });

  it('discovers CSV headers through the same bounded metadata contract', async () => {
    const filePath = path.join(fixtureRoot, 'sales.csv');
    fs.writeFileSync(
      filePath,
      'region,orders,revenue\nEast,10,99.5\nWest,12,120\n',
      'utf8',
    );

    const result = await new FileSchemaDiscoveryAdapter([fixtureRoot]).discover(
      {
        filePath,
        fileName: 'sales.csv',
      },
    );

    expect(result.tables).toHaveLength(1);
    expect(result.tables[0].kind).toBe('file');
    expect(result.tables[0].columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          physicalColumnName: 'region',
          normalizedType: 'string',
        }),
        expect.objectContaining({
          physicalColumnName: 'orders',
          normalizedType: 'integer',
        }),
        expect.objectContaining({
          physicalColumnName: 'revenue',
          normalizedType: 'decimal',
        }),
      ]),
    );
  });

  it('keeps normalized physical headers unique when generated suffixes collide', async () => {
    const filePath = path.join(fixtureRoot, 'colliding-headers.csv');
    fs.writeFileSync(
      filePath,
      'amount,amount,amount__2,column_4,\n1,2,3,4,5\n',
      'utf8',
    );

    const result = await new FileSchemaDiscoveryAdapter([fixtureRoot]).discover(
      {
        filePath,
        fileName: 'colliding-headers.csv',
      },
    );

    const physicalNames = result.tables[0].columns.map(
      (column) => column.physicalColumnName,
    );
    expect(new Set(physicalNames).size).toBe(physicalNames.length);
    expect(physicalNames).toEqual([
      'amount',
      'amount__2',
      'amount__2__2',
      'column_4',
      'column_5',
    ]);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'FILE_HEADER_COLLISION_NORMALIZED' }),
      ]),
    );
  });

  it('rejects files outside configured upload roots', async () => {
    const outsideRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'schema-outside-'),
    );
    const outsideFile = path.join(outsideRoot, 'outside.csv');
    fs.writeFileSync(outsideFile, 'id\n1\n', 'utf8');
    try {
      await expect(
        new FileSchemaDiscoveryAdapter([fixtureRoot]).discover({
          filePath: outsideFile,
          fileName: 'outside.csv',
        }),
      ).rejects.toThrow('SCHEMA_DISCOVERY_FILE_OUTSIDE_UPLOAD_ROOT');
    } finally {
      fs.rmSync(outsideRoot, { recursive: true, force: true });
    }
  });
});
