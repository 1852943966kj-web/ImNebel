import { DataService } from './data.service';

class MemoryRepository<T extends Record<string, any>> {
  public rows: T[] = [];
  private nextId = 1;

  create(payload: Partial<T>): T {
    return payload as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) entity.id = String(this.nextId++);
    this.rows.push(entity);
    return entity;
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) =>
      Object.entries(options.where).every(([key, value]) => row[key] === value),
    ) ?? null;
  }

  async find(): Promise<T[]> {
    return [...this.rows];
  }

  async findAndCount(): Promise<[T[], number]> {
    return [this.rows, this.rows.length];
  }

  async delete(): Promise<void> {}

  async remove(entity: T): Promise<T> {
    return entity;
  }
}

function createService() {
  const datasets = new MemoryRepository<any>();
  datasets.rows.push({ id: 'ds1', datasetCode: 'sales', datasetName: 'Sales' });
  const computed = new MemoryRepository<any>();
  const service = new DataService(
    new MemoryRepository<any>() as any,
    datasets as any,
    new MemoryRepository<any>() as any,
    new MemoryRepository<any>() as any,
    computed as any,
    new MemoryRepository<any>() as any,
    new MemoryRepository<any>() as any,
    {} as any,
  );
  return { service, computed };
}

describe('DataService computed field expression safety', () => {
  it('rejects unsafe computed field formulas', async () => {
    const { service, computed } = createService();

    await expect(
      service.createComputedField('ds1', {
        fieldCode: 'unsafe',
        fieldName: 'Unsafe',
        formulaExpr: 'pg_sleep(1)',
        returnType: 'number',
      } as any),
    ).rejects.toThrow('包含不安全内容');

    expect(computed.rows).toEqual([]);
  });
});
