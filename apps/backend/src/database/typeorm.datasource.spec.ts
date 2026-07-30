import appDataSource from './typeorm.datasource';

describe('TypeORM CLI data source', () => {
  it('does not load Jest spec files as migrations', () => {
    expect(appDataSource.options.migrations).toEqual([
      expect.stringContaining('/migrations/[0-9]*.{js,ts}'),
    ]);
  });
});
