import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';

const ADMIN_LEVELS = ['super_admin', 'admin', 'builder'];

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('未登录');
    }

    if (!ADMIN_LEVELS.includes(user.adminLevel)) {
      throw new ForbiddenException('无权访问管理端');
    }

    return true;
  }
}
