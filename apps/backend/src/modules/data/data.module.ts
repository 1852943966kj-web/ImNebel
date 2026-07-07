import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import {
  ComputedFieldEntity,
  DashboardEntity,
  DataSourceEntity,
  DatasetEntity,
  DatasetFieldEntity,
  FieldMappingEntity,
  SyncTaskEntity,
} from "../../database";
import { DataController } from "./data.controller";
import { DataService } from "./data.service";
import { IngestionService } from "./ingestion.service";
import { PermissionModule } from "../permission/permission.module";

@Module({
  imports: [
    PermissionModule,
    TypeOrmModule.forFeature([
      DataSourceEntity,
      DatasetEntity,
      DatasetFieldEntity,
      FieldMappingEntity,
      ComputedFieldEntity,
      DashboardEntity,
      SyncTaskEntity,
    ]),
  ],
  controllers: [DataController],
  providers: [DataService, IngestionService],
  exports: [DataService, IngestionService],
})
export class DataModule {}
