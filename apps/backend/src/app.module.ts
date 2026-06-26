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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}