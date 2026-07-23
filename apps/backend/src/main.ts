import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { appConfig } from './config/app.config';
import { getCorsOptions, getGlobalValidationPipeOptions } from './config/http.config';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { AuditRequestContext } from './common/audit/audit-request-context';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: true,
    rawBody: true,
  });
  // Ensure UTF-8 charset for JSON bodies (fixes Chinese character corruption)
  const express = require('express');
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));
  app.enableCors(getCorsOptions());
  const auditRequestContext = app.get(AuditRequestContext);
  app.use((request: { requestId?: string; ip?: string }, _response: unknown, next: () => void) =>
    auditRequestContext.run(request, next),
  );
  app.setGlobalPrefix('');
  app.useGlobalPipes(
    new ValidationPipe(getGlobalValidationPipeOptions()),
  );

  // Global infrastructure: unified response format and exception handling
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen(appConfig.port);
  console.log(`${appConfig.name} running on http://localhost:${appConfig.port}`);
}

void bootstrap();
