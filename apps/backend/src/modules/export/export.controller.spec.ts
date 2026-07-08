import { ExportController } from './export.controller';

describe('ExportController', () => {
  it('returns a downloadable export file for the current user', async () => {
    const buffer = Buffer.from('export-file');
    const exportService = {
      buildExportDownload: jest.fn().mockResolvedValue({
        fileName: 'dashboard-dash1-1710000000000.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer,
      }),
    };
    const controller = new ExportController(exportService as any);
    const response = {
      setHeader: jest.fn(),
    };

    const result = await (controller as any).downloadExportRecord('export1', 'u1', response);

    expect(exportService.buildExportDownload).toHaveBeenCalledWith('u1', 'export1');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      "attachment; filename*=UTF-8''dashboard-dash1-1710000000000.xlsx",
    );
    expect(result).toBe(buffer);
  });
});
