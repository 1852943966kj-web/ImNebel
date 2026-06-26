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

@Controller('api/common/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: { username: string; password: string },
  ) {
    return this.authService.login(body.username, body.password);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getCurrentUser(@CurrentUser() user: any) {
    return this.authService.getCurrentUser(user.userId);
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
  async getMenus() {
    // TODO: 后续从权限系统动态读取菜单，根据当前用户角色过滤可访问菜单
    return [
      { key: 'dashboard', label: '工作台' },
      { key: 'org', label: '组织与账号' },
      { key: 'permission', label: '权限中心' },
      { key: 'data', label: '数据中心' },
      { key: 'bi-dashboard', label: '看板中心' },
      { key: 'publish', label: '发布中心' },
      { key: 'audit', label: '审计日志' },
    ];
  }
}
