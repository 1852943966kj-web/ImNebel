import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { DiscoverSchemaDto } from './dto/discover-schema.dto';
import { SchemaDiscoveryService } from './schema-discovery.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin/data-sources')
export class SchemaDiscoveryController {
  constructor(
    private readonly schemaDiscoveryService: SchemaDiscoveryService,
  ) {}

  @Post(':sourceId/schema/discover')
  @RequirePermission('data-source:manage')
  discover(
    @Param('sourceId') sourceId: string,
    @Body() payload?: DiscoverSchemaDto,
  ) {
    return this.schemaDiscoveryService.discover(sourceId, payload ?? {});
  }
}
