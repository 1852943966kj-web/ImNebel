import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataSourceEntity } from '../../database/entities';
import { CommonStatus } from '../../database/enums/common.enums';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';
import {
  collectPlaintextSecretValues,
  redactSensitiveText,
} from '../security/secret-protection/secret-protection.types';
import { FileSchemaDiscoveryAdapter } from './file-schema-discovery.adapter';
import { MysqlSchemaDiscoveryAdapter } from './mysql-schema-discovery.adapter';
import { PostgresSchemaDiscoveryAdapter } from './postgres-schema-discovery.adapter';
import { buildSchemaDiscoveryResponse } from './schema-discovery.mapper';
import type {
  DatabaseDiscoveryConnection,
  DiscoveredSchema,
  FileDiscoveryConnection,
  SchemaDiscoveryRequest,
} from './schema-discovery.types';

type SupportedSourceType = 'postgresql' | 'mysql' | 'excel' | 'csv';

@Injectable()
export class SchemaDiscoveryService {
  private readonly logger = new Logger(SchemaDiscoveryService.name);

  constructor(
    @InjectRepository(DataSourceEntity)
    private readonly dataSourceRepository: Repository<DataSourceEntity>,
    private readonly secretProtectionService: SecretProtectionService,
    private readonly postgresAdapter: PostgresSchemaDiscoveryAdapter,
    private readonly mysqlAdapter: MysqlSchemaDiscoveryAdapter,
    private readonly fileAdapter: FileSchemaDiscoveryAdapter,
  ) {}

  private normalizeSourceType(sourceType: string): SupportedSourceType | null {
    const normalized = String(sourceType ?? '')
      .trim()
      .toLowerCase();
    if (['postgresql', 'postgres', 'pg'].includes(normalized))
      return 'postgresql';
    if (normalized === 'mysql') return 'mysql';
    if (['excel', 'xlsx', 'xls'].includes(normalized)) return 'excel';
    if (normalized === 'csv') return 'csv';
    return null;
  }

  private requiredString(value: unknown, name: string) {
    const result = ['string', 'number', 'bigint', 'boolean'].includes(
      typeof value,
    )
      ? String(value).trim()
      : '';
    if (!result) throw new BadRequestException(`数据源缺少 ${name} 配置`);
    return result;
  }

  private databaseConnection(
    config: Record<string, unknown>,
  ): DatabaseDiscoveryConnection {
    const port = Number(config.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new BadRequestException('数据源端口配置无效');
    }
    return {
      host: this.requiredString(config.host, 'host'),
      port,
      database: this.requiredString(config.database, 'database'),
      user: this.requiredString(config.username ?? config.user, 'username'),
      password: typeof config.password === 'string' ? config.password : '',
    };
  }

  private fileConnection(
    config: Record<string, unknown>,
  ): FileDiscoveryConnection {
    const filePath = this.requiredString(config.filePath, 'filePath');
    const fileName =
      (typeof config.fileName === 'string' ? config.fileName.trim() : '') ||
      filePath;
    return { filePath, fileName };
  }

  private async discoverWithAdapter(
    sourceType: SupportedSourceType,
    config: Record<string, unknown>,
  ): Promise<DiscoveredSchema> {
    if (sourceType === 'postgresql') {
      return this.postgresAdapter.discover(this.databaseConnection(config));
    }
    if (sourceType === 'mysql') {
      return this.mysqlAdapter.discover(this.databaseConnection(config));
    }
    return this.fileAdapter.discover(this.fileConnection(config));
  }

  async discover(sourceId: string, request: SchemaDiscoveryRequest = {}) {
    const source = await this.dataSourceRepository.findOne({
      where: { id: sourceId },
    });
    if (!source) throw new NotFoundException('DATA_SOURCE_NOT_FOUND');
    if (source.status !== CommonStatus.ACTIVE) {
      throw new BadRequestException('DATA_SOURCE_INACTIVE');
    }
    const sourceType = this.normalizeSourceType(source.sourceType);
    if (!sourceType) {
      throw new BadRequestException('SCHEMA_DISCOVERY_SOURCE_TYPE_UNSUPPORTED');
    }

    let revealedConfig: Record<string, unknown> | undefined;
    try {
      revealedConfig = await this.secretProtectionService.revealSensitiveValues<
        Record<string, unknown>
      >(source.configJson, {
        scope: `data-source:${source.sourceCode || source.id}`,
      });
      const discovered = await this.discoverWithAdapter(
        sourceType,
        revealedConfig,
      );
      return buildSchemaDiscoveryResponse({
        sourceId: source.id,
        sourceType,
        discovered,
        selectedTableKeys: request.selectedTableKeys,
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const exactSecrets = revealedConfig
        ? collectPlaintextSecretValues(revealedConfig)
        : [];
      const diagnostic: unknown =
        error instanceof Error ? error.message : error;
      this.logger.warn(
        `Schema discovery failed for source ${source.id}: ${redactSensitiveText(diagnostic, exactSecrets)}`,
      );
      throw new ServiceUnavailableException({
        code: 'SCHEMA_DISCOVERY_FAILED',
        message: 'Schema 发现失败',
      });
    }
  }
}
