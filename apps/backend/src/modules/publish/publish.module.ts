import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  CatalogEntity,
  CategoryEntity,
  DashboardEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
} from '../../database';
import { PublishController } from './publish.controller';
import { PublishService } from './publish.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CatalogEntity,
      CategoryEntity,
      DashboardEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
      DashboardPublishLogEntity,
    ]),
  ],
  controllers: [PublishController],
  providers: [PublishService],
  exports: [PublishService],
})
export class PublishModule {}
