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
import {
  redactSensitiveText,
  redactSensitiveValues,
} from '../../modules/security/secret-protection/secret-protection.types';

interface ErrorResponse {
  code: number;
  message: string;
  data: unknown;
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
    const request = ctx.getRequest<{ requestId?: string }>();
    const requestId = request.requestId ?? randomUUID();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string = '服务器内部错误';
    let code: number = status;
    let data: unknown = null;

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
          if ('data' in responseObj) data = responseObj.data;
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
          const structuredData = Object.fromEntries(
            Object.entries(responseObj).filter(
              ([key]) => !['statusCode', 'message', 'error'].includes(key),
            ),
          );
          if ('data' in responseObj) data = responseObj.data;
          else if (Object.keys(structuredData).length > 0)
            data = structuredData;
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
      message: redactSensitiveText(message),
      data: redactSensitiveValues(data),
      requestId,
    };

    response.status(status).json(errorResponse);
  }
}
