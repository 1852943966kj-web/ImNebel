import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiHtmlAssetController } from './ai-html-asset.controller';
import { AiHtmlAssetService } from './ai-html-asset.service';
import { AiHtmlEditSessionService } from './ai-html-edit-session.service';
import { AiHtmlLocalPatchTaskService } from './ai-html-local-patch-task.service';
import { AiHtmlMockPreviewService } from './ai-html-mock-preview.service';

describe('AiHtmlAssetController permissions', () => {
  it('requires dashboard creation and dataset read permissions', () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.promoteCandidate,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.getAsset,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.getEditSession,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.createLocalPatchTask,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.getLocalPatchTask,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.cancelLocalPatchTask,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.getMockPreview,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_METADATA_KEY,
        AiHtmlAssetController.prototype.queryMockPreview,
      ),
    ).toEqual(['dashboard:create', 'dataset:view']);
  });
});

describe('AiHtmlAssetController HTTP permissions', () => {
  let app: INestApplication;
  let currentUser: {
    userId: string;
    adminLevel: string;
    permissionCodes: string[];
  };
  const assetService = {
    promoteGenerationTask: jest.fn(async () => ({ id: '2' })),
    getAsset: jest.fn(async () => ({ id: '2' })),
  };
  const mockPreviewService = {
    describe: jest.fn(async () => ({ mode: 'mock', publishable: false })),
    query: jest.fn(async () => ({
      mode: 'mock',
      publishable: false,
      queryId: 'monthly_sales',
    })),
  };
  const editSessionService = {
    describe: jest.fn(async () => ({ mode: 'edit_index', publishable: false })),
  };
  const localPatchTaskService = {
    createTask: jest.fn(async () => ({ id: '91', status: 'queued' })),
    getTask: jest.fn(async () => ({ id: '91', status: 'succeeded' })),
    cancelTask: jest.fn(async () => ({ id: '91', status: 'cancelled' })),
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
      controllers: [AiHtmlAssetController],
      providers: [
        AdminGuard,
        { provide: AiHtmlAssetService, useValue: assetService },
        { provide: AiHtmlMockPreviewService, useValue: mockPreviewService },
        { provide: AiHtmlEditSessionService, useValue: editSessionService },
        {
          provide: AiHtmlLocalPatchTaskService,
          useValue: localPatchTaskService,
        },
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
      .post('/api/admin/ai-generation-tasks/1/promote')
      .send({ assetName: '销售驾驶舱' })
      .expect(403);
    expect(assetService.promoteGenerationTask).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/edit-session')
      .expect(403);
    expect(editSessionService.describe).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/local-patch-tasks')
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/local-patch-tasks/91')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/local-patch-tasks/91/cancel')
      .expect(403);
    expect(localPatchTaskService.createTask).not.toHaveBeenCalled();
    expect(localPatchTaskService.getTask).not.toHaveBeenCalled();
    expect(localPatchTaskService.cancelTask).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/mock-preview')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/mock-preview/queries/monthly_sales')
      .send({})
      .expect(403);
    expect(mockPreviewService.describe).not.toHaveBeenCalled();
    expect(mockPreviewService.query).not.toHaveBeenCalled();
  });

  it('allows a builder with both generation prerequisites', async () => {
    currentUser = {
      userId: 'builder-1',
      adminLevel: 'builder',
      permissionCodes: ['dashboard:create', 'dataset:view'],
    };
    await request(app.getHttpServer())
      .post('/api/admin/ai-generation-tasks/1/promote')
      .send({ assetName: '销售驾驶舱' })
      .expect(201, { id: '2' });
    expect(assetService.promoteGenerationTask).toHaveBeenCalledWith(
      '1',
      { assetName: '销售驾驶舱' },
      'builder-1',
    );
  });

  it('serves descriptor and one query only to a permitted builder', async () => {
    currentUser = {
      userId: 'builder-1',
      adminLevel: 'builder',
      permissionCodes: ['dashboard:create', 'dataset:view'],
    };
    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/edit-session?versionId=41')
      .expect(200, { mode: 'edit_index', publishable: false });
    expect(editSessionService.describe).toHaveBeenCalledWith(
      '42',
      'builder-1',
      '41',
    );

    const patchPayload = {
      assetVersionId: '41',
      bundleFingerprint: `sha256:${'a'.repeat(64)}`,
      editIndexFingerprint: `sha256:${'a'.repeat(64)}`,
      blockId: 'trend',
      nodeId: 'edit:trend:title',
      prompt: '缩短标题',
    };
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/local-patch-tasks')
      .send(patchPayload)
      .expect(201, { id: '91', status: 'queued' });
    expect(localPatchTaskService.createTask).toHaveBeenCalledWith(
      '42',
      patchPayload,
      'builder-1',
    );
    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/local-patch-tasks/91')
      .expect(200, { id: '91', status: 'succeeded' });
    expect(localPatchTaskService.getTask).toHaveBeenCalledWith(
      '42',
      '91',
      'builder-1',
    );
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/local-patch-tasks/91/cancel')
      .expect(201, { id: '91', status: 'cancelled' });
    expect(localPatchTaskService.cancelTask).toHaveBeenCalledWith(
      '42',
      '91',
      'builder-1',
    );

    await request(app.getHttpServer())
      .get('/api/admin/ai-html-assets/42/mock-preview')
      .expect(200, { mode: 'mock', publishable: false });
    expect(mockPreviewService.describe).toHaveBeenCalledWith('42', 'builder-1');

    const payload = {
      filters: [{ field: 'region', operator: 'eq', value: '华东' }],
    };
    await request(app.getHttpServer())
      .post('/api/admin/ai-html-assets/42/mock-preview/queries/monthly_sales')
      .send(payload)
      .expect(200, {
        mode: 'mock',
        publishable: false,
        queryId: 'monthly_sales',
      });
    expect(mockPreviewService.query).toHaveBeenCalledWith(
      '42',
      'monthly_sales',
      payload,
      'builder-1',
    );
  });
});
