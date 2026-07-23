import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSourceEntity } from '../../database/entities';
import { SecretProtectionModule } from '../security/secret-protection/secret-protection.module';
import { FileSchemaDiscoveryAdapter } from './file-schema-discovery.adapter';
import { MysqlSchemaDiscoveryAdapter } from './mysql-schema-discovery.adapter';
import { PostgresSchemaDiscoveryAdapter } from './postgres-schema-discovery.adapter';
import { SchemaDiscoveryController } from './schema-discovery.controller';
import { SchemaDiscoveryService } from './schema-discovery.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([DataSourceEntity]),
    SecretProtectionModule,
  ],
  controllers: [SchemaDiscoveryController],
  providers: [
    PostgresSchemaDiscoveryAdapter,
    MysqlSchemaDiscoveryAdapter,
    {
      provide: FileSchemaDiscoveryAdapter,
      useFactory: () => new FileSchemaDiscoveryAdapter(),
    },
    SchemaDiscoveryService,
  ],
})
export class SchemaDiscoveryModule {}
