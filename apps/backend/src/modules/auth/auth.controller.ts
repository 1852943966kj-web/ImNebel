import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

const ADMIN_MENUS = [
  { key: 'dashboard', label: '工作台' },
  { key: 'org', label: '组织与账号', requiredPermissionCodes: ['user:manage'] },
  {
    key: 'permission',
    label: '权限中心',
    requiredPermissionCodes: ['role:manage'],
  },
  {
    key: 'data',
    label: '数据中心',
    requiredPermissionCodes: ['dataset:view', 'data-source:manage'],
  },
  {
    key: 'bi-dashboard',
    label: '看板中心',
    requiredPermissionCodes: ['dashboard:view'],
  },
  {
    key: 'publish',
    label: '发布中心',
    requiredPermissionCodes: ['dashboard:publish'],
  },
  {
    key: 'audit',
    label: '审计日志',
    requiredPermissionCodes: ['system:settings'],
  },
  {
    key: 'ai-provider',
    label: 'AI API 配置',
    requiredPermissionCodes: ['ai-provider:manage'],
  },
];

@Controller('api/common/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: { username: string; password: string }) {
    return this.authService.login(body.username, body.password);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getCurrentUser(@CurrentUser() user: any) {
    const profile = await this.authService.getCurrentUser(user.userId);
    return {
      ...profile,
      permissionCodes: Array.isArray(user?.permissionCodes)
        ? user.permissionCodes.map(String)
        : [],
    };
  }

  @Post('logout')
  @HttpCode(200)
  async logout() {
    // JWT is stateless; client should discard the token.
    // Server-side token invalidation can be added later with a blacklist.
    return { message: '退出成功' };
  }

  @UseGuards(JwtAuthGuard)
  @Get('menus')
  async getMenus(@CurrentUser() user: any) {
    const permissionCodes = new Set(
      Array.isArray(user?.permissionCodes)
        ? user.permissionCodes.map(String)
        : [],
    );
    const canSeeAll =
      user?.adminLevel === 'super_admin' || permissionCodes.has('*');

    return ADMIN_MENUS.filter((item) => {
      if (canSeeAll || !item.requiredPermissionCodes?.length) return true;
      return item.requiredPermissionCodes.some((permissionCode) =>
        permissionCodes.has(permissionCode),
      );
    }).map(
      ({ requiredPermissionCodes: _requiredPermissionCodes, ...item }) => item,
    );
  }
}
