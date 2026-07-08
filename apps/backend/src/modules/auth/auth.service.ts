import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import {
  UserEntity,
  DepartmentEntity,
  RoleEntity,
  UserRoleRelEntity,
  CommonStatus,
} from '../../database';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository: Repository<UserRoleRelEntity>,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Validate user credentials and return user info (without password)
   */
  async validateUser(
    username: string,
    password: string,
  ): Promise<{
    userId: string;
    userCode: string;
    username: string;
    deptId: string | null;
    deptName: string | null;
    adminLevel: string;
    roles: Array<{ roleId: string; roleCode: string; roleName: string }>;
  }> {
    // Find user by userCode (username field is used as login identifier via userCode)
    const user = await this.userRepository.findOne({
      where: { userCode: username },
      select: {
        id: true,
        userCode: true,
        username: true,
        passwordHash: true,
        deptId: true,
        adminLevel: true,
        status: true,
      } as any,
    });

    if (!user) {
      throw new UnauthorizedException('用户名或密码错误');
    }

    if (user.status !== CommonStatus.ACTIVE) {
      throw new UnauthorizedException('账户已被禁用');
    }

    // Verify password
    if (!user.passwordHash) {
      throw new UnauthorizedException('用户名或密码错误');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('用户名或密码错误');
    }

    // Get department name
    let deptName: string | null = null;
    if (user.deptId) {
      const dept = await this.departmentRepository.findOne({
        where: { id: user.deptId },
      });
      deptName = dept?.deptName ?? null;
    }

    // Get user roles
    const roleRels = await this.userRoleRelRepository.find({
      where: { userId: user.id },
    });

    const roles: Array<{
      roleId: string;
      roleCode: string;
      roleName: string;
    }> = [];

    if (roleRels.length > 0) {
      const roleIds = roleRels.map((rel) => rel.roleId);
      const roleEntities = await this.roleRepository.findBy({ id: In(roleIds) });
      for (const roleRel of roleRels) {
        const roleEntity = roleEntities.find((r) => r.id === roleRel.roleId);
        if (roleEntity) {
          roles.push({
            roleId: roleEntity.id,
            roleCode: roleEntity.roleCode,
            roleName: roleEntity.roleName,
          });
        }
      }
    }

    return {
      userId: user.id,
      userCode: user.userCode,
      username: user.username,
      deptId: user.deptId,
      deptName,
      adminLevel: user.adminLevel,
      roles,
    };
  }

  /**
   * Login: validate credentials and return JWT token
   */
  async login(
    username: string,
    password: string,
  ): Promise<{
    accessToken: string;
    expiresIn: number;
    user: {
      userId: string;
      userCode: string;
      username: string;
      deptId: string | null;
      deptName: string | null;
      adminLevel: string;
      roles: Array<{
        roleId: string;
        roleCode: string;
        roleName: string;
      }>;
    };
  }> {
    const user = await this.validateUser(username, password);
    await this.recordSuccessfulLogin(user.userId);

    const payload = {
      sub: user.userId,
      username: user.userCode,
      adminLevel: user.adminLevel,
    };

    const expiresIn = 86400; // 24 hours in seconds

    const accessToken = this.jwtService.sign(payload, {
      expiresIn,
    });

    return {
      accessToken,
      expiresIn,
      user,
    };
  }

  private async recordSuccessfulLogin(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
    });
    if (!user) return;
    user.lastLoginAt = new Date();
    await this.userRepository.save(user);
  }

  /**
   * Get current user info by userId
   */
  async getCurrentUser(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException('用户不存在');
    }

    // Get department name
    let deptName: string | null = null;
    if (user.deptId) {
      const dept = await this.departmentRepository.findOne({
        where: { id: user.deptId },
      });
      deptName = dept?.deptName ?? null;
    }

    // Get user roles
    const roleRels = await this.userRoleRelRepository.find({
      where: { userId: user.id },
    });

    const roles: Array<{
      roleId: string;
      roleCode: string;
      roleName: string;
    }> = [];

    if (roleRels.length > 0) {
      const roleIds = roleRels.map((rel) => rel.roleId);
      const roleEntities = await this.roleRepository.findBy({ id: In(roleIds) });
      for (const roleRel of roleRels) {
        const roleEntity = roleEntities.find((r) => r.id === roleRel.roleId);
        if (roleEntity) {
          roles.push({
            roleId: roleEntity.id,
            roleCode: roleEntity.roleCode,
            roleName: roleEntity.roleName,
          });
        }
      }
    }

    return {
      userId: user.id,
      userCode: user.userCode,
      username: user.username,
      deptId: user.deptId,
      deptName,
      adminLevel: user.adminLevel,
      roles,
    };
  }
}
