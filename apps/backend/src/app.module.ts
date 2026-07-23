import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database';
import { AuthModule } from './modules/auth/auth.module';
import { OrgModule } from './modules/org/org.module';
import { PermissionModule } from './modules/permission/permission.module';
import { DataModule } from './modules/data/data.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { PublishModule } from './modules/publish/publish.module';
import { PortalModule } from './modules/portal/portal.module';
import { ExportModule } from './modules/export/export.module';
import { AnalysisModule } from './modules/analysis/analysis.module';
import { AuditModule } from './modules/audit/audit.module';
import { SemanticModelModule } from './modules/semantic-model/semantic-model.module';
import { SchemaDiscoveryModule } from './modules/schema-discovery/schema-discovery.module';
import { AiProviderModule } from './modules/ai-provider/ai-provider.module';
import { AiContextModule } from './modules/ai-context/ai-context.module';
import { AiGenerationModule } from './modules/ai-generation/ai-generation.module';
import { AiHtmlAssetModule } from './modules/ai-html-asset/ai-html-asset.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    DatabaseModule,
    AuthModule,
    OrgModule,
    PermissionModule,
    DataModule,
    DashboardModule,
    AnalysisModule,
    PublishModule,
    PortalModule,
    ExportModule,
    AuditModule,
    SemanticModelModule,
    SchemaDiscoveryModule,
    AiProviderModule,
    AiContextModule,
    AiGenerationModule,
    AiHtmlAssetModule,
    WorkspaceModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
