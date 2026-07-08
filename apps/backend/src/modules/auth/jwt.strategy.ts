import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { In, Repository } from 'typeorm';
import {
  UserEntity,
  CommonStatus,
  PermissionEntity,
  RolePermissionRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { resolveJwtSecret } from './jwt-secret';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly configService: ConfigService,
    @Optional()
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository?: Repository<UserRoleRelEntity>,
    @Optional()
    @InjectRepository(RolePermissionRelEntity)
    private readonly rolePermissionRelRepository?: Repository<RolePermissionRelEntity>,
    @Optional()
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository?: Repository<PermissionEntity>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(configService),
    });
  }

  async validate(payload: { sub: string; username: string; adminLevel: string }) {
    const user = await this.userRepository.findOne({
      where: { id: payload.sub },
    });

    if (!user) {
      throw new UnauthorizedException('用户不存在或已失效');
    }

    if (user.status !== CommonStatus.ACTIVE) {
      throw new UnauthorizedException('账户已被禁用');
    }

    const permissionCodes = await this.resolvePermissionCodes(user.id, user.adminLevel);

    return {
      userId: user.id,
      userCode: user.userCode,
      username: user.username,
      deptId: user.deptId,
      adminLevel: user.adminLevel,
      permissionCodes,
    };
  }

  private async resolvePermissionCodes(userId: string, adminLevel: string) {
    if (adminLevel === 'super_admin') return ['*'];
    if (!this.userRoleRelRepository || !this.rolePermissionRelRepository || !this.permissionRepository) {
      return [];
    }

    const roleRels = await this.userRoleRelRepository.find({ where: { userId } });
    const roleIds = [...new Set(roleRels.map((item) => item.roleId).filter(Boolean))];
    if (!roleIds.length) return [];

    const rolePermissionRels = await this.rolePermissionRelRepository.find({
      where: { roleId: In(roleIds) },
    } as any);
    const permissionIds = [...new Set(rolePermissionRels.map((item) => item.permissionId).filter(Boolean))];
    if (!permissionIds.length) return [];

    const permissions = await this.permissionRepository.find({
      where: { id: In(permissionIds), status: CommonStatus.ACTIVE },
    } as any);

    return [...new Set(permissions.map((item) => item.permissionCode).filter(Boolean))];
  }
}
