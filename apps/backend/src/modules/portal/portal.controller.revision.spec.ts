import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

describe('Portal revision HTTP contracts', () => {
  let app: INestApplication;
  const portalService = {
    getPortalDashboardRevisions: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [PortalController],
      providers: [{ provide: PortalService, useValue: portalService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          context.switchToHttp().getRequest().user = { userId: 'user-1' };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns changed revisions in the standard API envelope with the ETag', async () => {
    const revision = {
      dashboardId: '1',
      publishRevision: 'publish-4',
      dataRevision: '7',
    };
    portalService.getPortalDashboardRevisions.mockResolvedValueOnce({
      status: 200,
      etag: '"portal:1:4"',
      data: revision,
    });

    const response = await request(app.getHttpServer())
      .get('/api/portal/dashboards/1/revisions')
      .expect(200)
      .expect('ETag', '"portal:1:4"')
      .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual(expect.objectContaining({
      code: 0,
      message: 'success',
      data: revision,
      requestId: expect.any(String),
    }));
    expect(portalService.getPortalDashboardRevisions).toHaveBeenCalledWith('1', 'user-1', undefined);
  });
});
