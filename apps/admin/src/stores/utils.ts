export function deepCopy<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  return JSON.parse(JSON.stringify(obj));
}

export function generateId(): string {
  return 'comp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
}
