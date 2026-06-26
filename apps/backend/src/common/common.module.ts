import { Module, Global } from '@nestjs/common';
import { TransformInterceptor } from './interceptors/transform.interceptor';
import { HttpExceptionFilter } from './filters/http-exception.filter';

@Global()
@Module({
  providers: [TransformInterceptor, HttpExceptionFilter],
  exports: [TransformInterceptor, HttpExceptionFilter],
})
export class CommonModule {}
