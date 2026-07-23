import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiProviderAdminService } from './ai-provider-admin.service';
import { AiProviderController } from './ai-provider.controller';

describe('AiProviderController permissions', () => {
  it('requires ai-provider:manage for the entire controller', () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiProviderController,
      ),
    ).toEqual(['ai-provider:manage']);
  });
});

describe('AiProviderController HTTP permissions', () => {
  let app: INestApplication;
  let currentUser: {
    userId: string;
    adminLevel: string;
    permissionCodes: string[];
  };
  const adminService = {
    listProviders: jest.fn(async () => []),
  };

  beforeAll(async () => {
    const jwtGuard = {
      canActivate: (context: {
        switchToHttp(): { getRequest(): { user?: typeof currentUser } };
      }) => {
        context.switchToHttp().getRequest().user = currentUser;
        return true;
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [AiProviderController],
      providers: [
        AdminGuard,
        { provide: AiProviderAdminService, useValue: adminService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(jwtGuard)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 403 before invoking the service when permission is missing', async () => {
    currentUser = {
      userId: 'admin-without-provider-permission',
      adminLevel: 'admin',
      permissionCodes: ['system:settings'],
    };

    await request(app.getHttpServer())
      .get('/api/admin/ai-provider-configs')
      .expect(403);

    expect(adminService.listProviders).not.toHaveBeenCalled();
  });

  it('allows an administrator with ai-provider:manage', async () => {
    currentUser = {
      userId: 'provider-admin',
      adminLevel: 'admin',
      permissionCodes: ['ai-provider:manage'],
    };

    await request(app.getHttpServer())
      .get('/api/admin/ai-provider-configs')
      .expect(200, []);

    expect(adminService.listProviders).toHaveBeenCalledTimes(1);
  });
});
