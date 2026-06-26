import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { randomUUID } from 'node:crypto';

interface ErrorResponse {
  code: number;
  message: string;
  data: null;
  requestId: string;
}

const HTTP_STATUS_MESSAGE_MAP: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: '参数错误',
  [HttpStatus.UNAUTHORIZED]: '未登录',
  [HttpStatus.FORBIDDEN]: '无权限',
  [HttpStatus.NOT_FOUND]: '不存在',
  [HttpStatus.CONFLICT]: '冲突',
  [HttpStatus.INTERNAL_SERVER_ERROR]: '服务器错误',
};

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const requestId = randomUUID();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string = '服务器内部错误';
    let code: number = status;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = status;
      const exceptionResponse = exception.getResponse();

      if (exception instanceof BadRequestException) {
        // Extract validation error details from class-validator
        if (
          typeof exceptionResponse === 'object' &&
          exceptionResponse !== null
        ) {
          const responseObj = exceptionResponse as Record<string, unknown>;
          const responseMessage = responseObj.message;
          if (Array.isArray(responseMessage)) {
            message = responseMessage.join('; ');
          } else if (typeof responseMessage === 'string') {
            message = responseMessage;
          } else {
            message = HTTP_STATUS_MESSAGE_MAP[status] || '参数错误';
          }
        }
      } else {
        // For other HttpExceptions, derive message from status or exception
        if (
          typeof exceptionResponse === 'object' &&
          exceptionResponse !== null
        ) {
          const responseObj = exceptionResponse as Record<string, unknown>;
          if (typeof responseObj.message === 'string') {
            message = responseObj.message;
          } else {
            message = HTTP_STATUS_MESSAGE_MAP[status] || exception.message;
          }
        } else {
          message = HTTP_STATUS_MESSAGE_MAP[status] || exception.message;
        }
      }
    }

    const errorResponse: ErrorResponse = {
      code,
      message,
      data: null,
      requestId,
    };

    response.status(status).json(errorResponse);
  }
}
