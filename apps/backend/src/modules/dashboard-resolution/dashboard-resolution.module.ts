import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalysisTableEntity, DashboardComponentDependencyEntity, DashboardDefinitionResolutionEntity } from '../../database/entities';
import { DashboardResolutionService } from './dashboard-resolution.service';

@Module({
  imports: [TypeOrmModule.forFeature([AnalysisTableEntity, DashboardDefinitionResolutionEntity, DashboardComponentDependencyEntity])],
  providers: [DashboardResolutionService],
  exports: [DashboardResolutionService],
})
export class DashboardResolutionModule {}
