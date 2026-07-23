import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiGenerationController } from './ai-generation.controller';
import { AiGenerationTaskService } from './ai-generation-task.service';

describe('AiGenerationController permissions', () => {
  it('requires dashboard creation and dataset read permissions', () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiGenerationController.prototype.createTask,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiGenerationController.prototype.getProviderOptions,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
  });
});

describe('AiGenerationController HTTP permissions', () => {
  let app: INestApplication;
  let currentUser: {
    userId: string;
    adminLevel: string;
    permissionCodes: string[];
  };
  const taskService = {
    createTask: jest.fn(async () => ({ id: '1', status: 'queued' })),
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
      controllers: [AiGenerationController],
      providers: [
        AdminGuard,
        { provide: AiGenerationTaskService, useValue: taskService },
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

  it('returns 403 when either required permission is missing', async () => {
    currentUser = {
      userId: 'provider-admin-only',
      adminLevel: 'admin',
      permissionCodes: ['ai-provider:manage', 'dashboard:create'],
    };
    await request(app.getHttpServer())
      .post('/api/admin/ai-generation-tasks')
      .send({
        semanticModelVersionId: '1',
        prompt: '生成销售仪表盘',
      })
      .expect(403);
    expect(taskService.createTask).not.toHaveBeenCalled();
  });

  it('allows a builder with both generation prerequisites', async () => {
    currentUser = {
      userId: 'builder-1',
      adminLevel: 'builder',
      permissionCodes: ['dashboard:create', 'dataset:view'],
    };
    await request(app.getHttpServer())
      .post('/api/admin/ai-generation-tasks')
      .send({
        semanticModelVersionId: '1',
        prompt: '生成销售仪表盘',
      })
      .expect(201, { id: '1', status: 'queued' });
    expect(taskService.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ semanticModelVersionId: '1' }),
      'builder-1',
    );
  });
});
