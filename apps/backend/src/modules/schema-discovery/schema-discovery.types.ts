import type { SemanticModelDefinition } from '../semantic-model/semantic-model.types';

export type NormalizedSchemaDataType =
  | 'string'
  | 'integer'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'time'
  | 'json'
  | 'binary'
  | 'uuid'
  | 'unknown';

export type DiscoveredTableKind = 'table' | 'view' | 'sheet' | 'file';

export interface DatabaseDiscoveryConnection {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface FileDiscoveryConnection {
  filePath: string;
  fileName: string;
}

export interface DiscoveredColumn {
  physicalColumnName: string;
  displayName: string;
  ordinalPosition: number;
  nativeType: string;
  normalizedType: NormalizedSchemaDataType;
  nullable: boolean;
  characterMaximumLength: number | null;
  numericPrecision: number | null;
  numericScale: number | null;
  isPrimaryKey: boolean;
}

export interface DiscoveredPrimaryKey {
  name: string | null;
  columnNames: string[];
}

export interface DiscoveredForeignKey {
  name: string;
  columnNames: string[];
  referencedSchemaName: string | null;
  referencedTableName: string;
  referencedColumnNames: string[];
  updateRule?: string | null;
  deleteRule?: string | null;
}

export interface DiscoveredTable {
  schemaName: string | null;
  physicalTableName: string;
  displayName: string;
  kind: DiscoveredTableKind;
  columns: DiscoveredColumn[];
  primaryKey: DiscoveredPrimaryKey | null;
  foreignKeys: DiscoveredForeignKey[];
}

export interface SchemaDiscoveryWarning {
  code: string;
  message: string;
  tableKey?: string;
}

export interface DiscoveredSchema {
  tables: DiscoveredTable[];
  warnings: SchemaDiscoveryWarning[];
}

export interface SchemaDiscoveryRequest {
  selectedTableKeys?: string[];
}

export interface PublicDiscoveredTable extends DiscoveredTable {
  tableKey: string;
  selected: boolean;
}

export interface SchemaDiscoveryResponse {
  source: {
    sourceId: string;
    sourceType: 'postgresql' | 'mysql' | 'excel' | 'csv';
  };
  discoveredAt: string;
  fingerprint: string;
  tables: PublicDiscoveredTable[];
  selection: {
    requestedTableKeys: string[];
    selectedTableKeys: string[];
    missingTableKeys: string[];
  };
  semanticDraft: SemanticModelDefinition;
  warnings: SchemaDiscoveryWarning[];
}
