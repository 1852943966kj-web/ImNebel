import { BadRequestException } from '@nestjs/common';
import { DataController } from './data.controller';

describe('DataController upload validation', () => {
  it('rejects data source upload requests without a file before calling service', async () => {
    const dataService = { createDataSourceWithFile: jest.fn() };
    const controller = new DataController(dataService as any);

    expect(() => controller.uploadDataSource(
      undefined as any,
      'sales_file',
      'Sales File',
      'Excel',
      'file',
      'manual',
      'u1',
    )).toThrow(BadRequestException);

    expect(dataService.createDataSourceWithFile).not.toHaveBeenCalled();
  });
});
