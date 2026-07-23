import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../decorators/require-permission.decorator';

const ADMIN_LEVELS = ['super_admin', 'admin', 'builder'];

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly reflector?: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('未登录');
    }

    if (!ADMIN_LEVELS.includes(user.adminLevel)) {
      throw new ForbiddenException('无权访问管理端');
    }

    const requiredPermissionCodes =
      this.reflector?.getAllAndOverride<string[]>(REQUIRE_PERMISSION_METADATA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (!requiredPermissionCodes.length || user.adminLevel === 'super_admin') {
      return true;
    }

    const grantedPermissionCodes = new Set(
      Array.isArray(user.permissionCodes) ? user.permissionCodes.map(String) : [],
    );
    const missingPermissionCodes = requiredPermissionCodes.filter(
      (permissionCode) => !grantedPermissionCodes.has(permissionCode),
    );
    if (missingPermissionCodes.length) {
      throw new ForbiddenException(`缺少权限：${missingPermissionCodes.join(',')}`);
    }

    return true;
  }
}
