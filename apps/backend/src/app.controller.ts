import { Controller, Get } from '@nestjs/common';
import { appConfig } from './config/app.config';
import type { HealthStatus } from './common/dto/health-status.dto';

@Controller()
export class AppController {
  @Get('health')
  getHealth(): HealthStatus {
    return {
      service: appConfig.name,
      version: appConfig.version,
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}