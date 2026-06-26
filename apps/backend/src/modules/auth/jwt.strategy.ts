import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { UserEntity, CommonStatus } from '../../database';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly configService: ConfigService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET') || 'sanqingqi-bi-jwt-secret',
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

    return {
      userId: user.id,
      userCode: user.userCode,
      username: user.username,
      deptId: user.deptId,
      adminLevel: user.adminLevel,
    };
  }
}
