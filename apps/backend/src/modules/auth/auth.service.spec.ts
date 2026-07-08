import { AuthService } from './auth.service';
import { CommonStatus } from '../../database';

jest.mock('bcrypt', () => ({
  compare: jest.fn(async () => true),
}));

function createRepository<T extends Record<string, any>>(rows: T[] = []) {
  return {
    rows,
    findOne: jest.fn(async (options?: { where?: Partial<T> }) => {
      const where = options?.where ?? {};
      return rows.find((row) => Object.entries(where).every(([key, value]) => row[key] === value)) ?? null;
    }),
    find: jest.fn(async (options?: { where?: Partial<T> }) => {
      const where = options?.where ?? {};
      return rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
    }),
    findBy: jest.fn(async (where: Partial<T>) => {
      const entries = Object.entries(where);
      return rows.filter((row) => entries.every(([key, value]) => {
        if (value && typeof value === 'object' && '_value' in value) {
          return (value as any)._value.includes(row[key]);
        }
        return row[key] === value;
      }));
    }),
    save: jest.fn(async (entity: T) => entity),
  };
}

describe('AuthService login auditing', () => {
  it('updates lastLoginAt after a successful login', async () => {
    const user = {
      id: 'u1',
      userCode: 'admin',
      username: '管理员',
      passwordHash: 'hashed',
      deptId: null,
      adminLevel: 'super_admin',
      status: CommonStatus.ACTIVE,
      lastLoginAt: null,
    };
    const userRepository = createRepository([user]);
    const service = new AuthService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { sign: jest.fn(() => 'token') } as any,
    );

    await service.login('admin', 'admin123');

    expect(user.lastLoginAt).toBeInstanceOf(Date);
    expect(userRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: 'u1',
      lastLoginAt: expect.any(Date),
    }));
  });
});
