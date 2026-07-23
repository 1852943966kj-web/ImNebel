import * as fs from 'node:fs';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import type {
  DiscoveredColumn,
  DiscoveredSchema,
  FileDiscoveryConnection,
  NormalizedSchemaDataType,
  SchemaDiscoveryWarning,
} from './schema-discovery.types';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_SHEETS = 128;
const MAX_COLUMNS = 256;
const SAMPLE_ROWS = 100;

function isWithinRoot(filePath: string, rootPath: string) {
  const relative = path.relative(rootPath, filePath);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}

function cellType(
  cell: XLSX.CellObject | undefined,
): NormalizedSchemaDataType | null {
  if (!cell || cell.v === undefined || cell.v === null || cell.v === '')
    return null;
  if (cell.t === 'd' || cell.v instanceof Date) return 'datetime';
  if (typeof cell.v === 'boolean') return 'boolean';
  if (typeof cell.v === 'number') {
    return Number.isInteger(cell.v) ? 'integer' : 'decimal';
  }
  if (typeof cell.v === 'string') {
    const value = cell.v.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date';
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(value)) return 'datetime';
    return 'string';
  }
  return 'unknown';
}

function combineTypes(
  types: Set<NormalizedSchemaDataType>,
): NormalizedSchemaDataType {
  if (!types.size) return 'unknown';
  if (types.size === 1) return [...types][0];
  if (types.size === 2 && types.has('integer') && types.has('decimal'))
    return 'decimal';
  if (types.size === 2 && types.has('date') && types.has('datetime'))
    return 'datetime';
  return 'string';
}

function decimalScale(value: number) {
  if (Number.isInteger(value)) return 0;
  const text = value.toString().toLowerCase();
  if (text.includes('e-')) return Number(text.split('e-')[1]);
  return (text.split('.')[1] ?? '').length;
}

export class FileSchemaDiscoveryAdapter {
  private readonly allowedRoots: string[];

  constructor(allowedRoots?: string[]) {
    this.allowedRoots = (
      allowedRoots ?? [
        path.resolve(process.cwd(), 'uploads/data-sources'),
        path.resolve(process.cwd(), '../../uploads/data-sources'),
        path.resolve(process.cwd(), 'apps/backend/uploads/data-sources'),
      ]
    ).map((root) => path.resolve(root));
  }

  private resolveFilePath(rawPath: string) {
    const value = String(rawPath ?? '').trim();
    if (!value) throw new Error('SCHEMA_DISCOVERY_FILE_PATH_MISSING');
    const candidates = path.isAbsolute(value)
      ? [path.resolve(value)]
      : [
          path.resolve(process.cwd(), value),
          path.resolve(process.cwd(), '../..', value),
        ];
    for (const candidate of [...new Set(candidates)]) {
      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile())
        continue;
      const realFilePath = fs.realpathSync(candidate);
      const permitted = this.allowedRoots.some((root) => {
        if (!fs.existsSync(root)) return false;
        return isWithinRoot(realFilePath, fs.realpathSync(root));
      });
      if (permitted) return realFilePath;
    }
    if (candidates.some((candidate) => fs.existsSync(candidate))) {
      throw new Error('SCHEMA_DISCOVERY_FILE_OUTSIDE_UPLOAD_ROOT');
    }
    throw new Error('SCHEMA_DISCOVERY_FILE_NOT_FOUND');
  }

  async discover(config: FileDiscoveryConnection): Promise<DiscoveredSchema> {
    const filePath = this.resolveFilePath(config.filePath);
    const extension = path.extname(config.fileName || filePath).toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(extension)) {
      throw new Error('SCHEMA_DISCOVERY_FILE_TYPE_UNSUPPORTED');
    }
    const stat = await fs.promises.stat(filePath);
    if (stat.size > MAX_FILE_BYTES) {
      throw new Error('SCHEMA_DISCOVERY_FILE_TOO_LARGE');
    }
    const workbook = XLSX.readFile(filePath, {
      cellDates: true,
      cellNF: true,
      sheetRows: SAMPLE_ROWS + 1,
    });
    const warnings: SchemaDiscoveryWarning[] = [
      {
        code: 'FILE_KEYS_NOT_AVAILABLE',
        message: 'Excel/CSV 不提供可靠的主键和外键元数据',
      },
    ];
    if (workbook.SheetNames.length > MAX_SHEETS) {
      warnings.push({
        code: 'SHEET_LIMIT_REACHED',
        message: `仅返回前 ${MAX_SHEETS} 个工作表`,
      });
    }
    const sheetNames = workbook.SheetNames.slice(0, MAX_SHEETS);
    const tables = sheetNames.flatMap((sheetName, sheetIndex) => {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet?.['!ref']) return [];
      const range = XLSX.utils.decode_range(sheet['!ref']);
      const totalColumns = range.e.c - range.s.c + 1;
      const columnCount = Math.min(totalColumns, MAX_COLUMNS);
      if (totalColumns > MAX_COLUMNS) {
        warnings.push({
          code: 'FILE_COLUMN_LIMIT_REACHED',
          message: `工作表 ${sheetName} 仅返回前 ${MAX_COLUMNS} 个字段`,
        });
      }
      const duplicateHeaders = new Map<string, number>();
      const usedPhysicalColumnNames = new Set<string>();
      const headers = Array.from({ length: columnCount }, (_item, offset) => {
        const columnIndex = range.s.c + offset;
        const headerCell = sheet[
          XLSX.utils.encode_cell({ r: range.s.r, c: columnIndex })
        ] as XLSX.CellObject | undefined;
        const displayName =
          String(headerCell?.v ?? '').trim() || `column_${offset + 1}`;
        const occurrence = (duplicateHeaders.get(displayName) ?? 0) + 1;
        duplicateHeaders.set(displayName, occurrence);
        const expectedPhysicalName =
          occurrence === 1 ? displayName : `${displayName}__${occurrence}`;
        let physicalColumnName = expectedPhysicalName;
        let collisionSuffix = Math.max(occurrence, 1);
        while (usedPhysicalColumnNames.has(physicalColumnName)) {
          collisionSuffix += 1;
          physicalColumnName = `${displayName}__${collisionSuffix}`;
        }
        usedPhysicalColumnNames.add(physicalColumnName);
        if (physicalColumnName !== expectedPhysicalName) {
          warnings.push({
            code: 'FILE_HEADER_COLLISION_NORMALIZED',
            message: `工作表 ${sheetName} 的字段 ${displayName} 已重命名为 ${physicalColumnName}`,
          });
        }
        return {
          displayName,
          physicalColumnName,
          columnIndex,
        };
      });
      for (const [header, count] of duplicateHeaders) {
        if (count > 1) {
          warnings.push({
            code: 'FILE_DUPLICATE_HEADER_NORMALIZED',
            message: `工作表 ${sheetName} 的重复字段 ${header} 已按序号规范化`,
          });
        }
      }
      const lastSampleRow = Math.min(range.e.r, range.s.r + SAMPLE_ROWS);
      const columns: DiscoveredColumn[] = headers.map((header, index) => {
        const types = new Set<NormalizedSchemaDataType>();
        let nullable = lastSampleRow <= range.s.r;
        let maximumLength = 0;
        let maximumScale = 0;
        for (
          let rowIndex = range.s.r + 1;
          rowIndex <= lastSampleRow;
          rowIndex += 1
        ) {
          const cell = sheet[
            XLSX.utils.encode_cell({ r: rowIndex, c: header.columnIndex })
          ] as XLSX.CellObject | undefined;
          const type = cellType(cell);
          if (!type) {
            nullable = true;
            continue;
          }
          types.add(type);
          if (typeof cell?.v === 'string')
            maximumLength = Math.max(maximumLength, cell.v.length);
          if (typeof cell?.v === 'number')
            maximumScale = Math.max(maximumScale, decimalScale(cell.v));
        }
        const normalizedType = combineTypes(types);
        return {
          physicalColumnName: header.physicalColumnName,
          displayName: header.displayName,
          ordinalPosition: index + 1,
          nativeType: normalizedType,
          normalizedType,
          nullable,
          characterMaximumLength: maximumLength || null,
          numericPrecision: null,
          numericScale: ['integer', 'decimal'].includes(normalizedType)
            ? maximumScale
            : null,
          isPrimaryKey: false,
        };
      });
      return [
        {
          schemaName: null,
          physicalTableName:
            extension === '.csv' && sheetIndex === 0
              ? path.parse(config.fileName || filePath).name
              : sheetName,
          displayName:
            extension === '.csv' && sheetIndex === 0
              ? path.parse(config.fileName || filePath).name
              : sheetName,
          kind: extension === '.csv' ? ('file' as const) : ('sheet' as const),
          columns,
          primaryKey: null,
          foreignKeys: [],
        },
      ];
    });
    return { tables, warnings };
  }
}
