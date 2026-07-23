import { BadRequestException } from '@nestjs/common';

const ALLOWED_EXPRESSION_FUNCTIONS = new Set([
  'abs',
  'ceil',
  'coalesce',
  'floor',
  'month_start',
  'nullif',
  'round',
  'safe_divide',
]);

const DANGEROUS_SQL_PATTERN =
  /(;|--|\/\*|\*\/|\b(select|from|where|union|drop|delete|update|insert|alter|create|truncate|grant|revoke|copy|execute|call|do|pg_sleep)\b)/i;

export function assertSafeExpression(expression: string, label = '表达式') {
  const source = String(expression || '').trim();
  if (!source) {
    throw new BadRequestException(`${label}不能为空`);
  }

  const sanitized = stripQuotedExpressionParts(source);
  if (DANGEROUS_SQL_PATTERN.test(sanitized)) {
    throw new BadRequestException(`${label}包含不安全内容`);
  }

  const functionNames = findFunctionNames(sanitized);
  const disallowedFunctions = functionNames.filter((name) => !ALLOWED_EXPRESSION_FUNCTIONS.has(name));
  if (disallowedFunctions.length) {
    throw new BadRequestException(`${label}包含不安全内容: ${disallowedFunctions.join(', ')}`);
  }
}

function stripQuotedExpressionParts(source: string) {
  let result = '';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '`') {
      const end = source.indexOf('`', index + 1);
      if (end < 0) {
        result += ' FIELD ';
        break;
      }
      result += ' FIELD ';
      index = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const end = findStringEnd(source, index, char);
      result += ' STRING ';
      index = end;
      continue;
    }
    result += char;
  }
  return result;
}

function findStringEnd(source: string, start: number, quote: string) {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === quote) {
      if (source[index + 1] === quote) {
        index += 2;
        continue;
      }
      return index;
    }
    if (source[index] === '\\') {
      index += 2;
      continue;
    }
    index += 1;
  }
  return source.length - 1;
}

function findFunctionNames(source: string) {
  const names = new Set<string>();
  const pattern = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const name = match[1].toLowerCase();
    const before = source.slice(0, match.index).trimEnd();
    if (before.endsWith('when') || before.endsWith('then')) continue;
    names.add(name);
  }
  return [...names];
}
