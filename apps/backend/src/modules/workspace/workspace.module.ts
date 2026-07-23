import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AnalysisTableEntity,
  DashboardEntity,
  DashboardPublishEntity,
  DataSourceEntity,
  DataSyncLogEntity,
  DatasetEntity,
} from '../../database';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DataSourceEntity,
      DatasetEntity,
      AnalysisTableEntity,
      DashboardEntity,
      DashboardPublishEntity,
      DataSyncLogEntity,
    ]),
  ],
  controllers: [WorkspaceController],
  providers: [WorkspaceService],
  exports: [WorkspaceService],
})
export class WorkspaceModule {}
