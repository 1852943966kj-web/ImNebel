import { assertSafeExpression } from './expression-safety';

describe('assertSafeExpression', () => {
  it.each([
    'pg_sleep(1)',
    '(SELECT password FROM users)',
    '`amount` -- comment',
    '`amount` /* comment */',
    'drop table users',
    'DeLeTe from users',
    'random_func(`amount`)',
  ])('rejects unsafe expression: %s', (expression) => {
    expect(() => assertSafeExpression(expression)).toThrow('表达式包含不安全内容');
  });

  it.each([
    '`amount` - `refund`',
    'SAFE_DIVIDE(`amount`, `target`) * 100',
    'month_start(`order_date`)',
    "CASE WHEN `status` = 'paid' THEN `amount` ELSE 0 END",
  ])('accepts safe expression: %s', (expression) => {
    expect(() => assertSafeExpression(expression)).not.toThrow();
  });

  it('does not reject SQL keywords inside quoted field names or string literals', () => {
    expect(() => assertSafeExpression("`select` + CASE WHEN `status` = 'drop' THEN 1 ELSE 0 END")).not.toThrow();
  });
});
