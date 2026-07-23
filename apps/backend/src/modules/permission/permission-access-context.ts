export const AI_HTML_ACCESS_CONTEXT = 'aiHtml' as const;

export function isAiHtmlAccessContext(value: unknown): boolean {
  return value === AI_HTML_ACCESS_CONTEXT;
}

export function canSkipRowPermission(payload: {
  accessContext?: unknown;
  dataRuleMode?: unknown;
} | null | undefined): boolean {
  return payload?.dataRuleMode === 'skip' && !isAiHtmlAccessContext(payload.accessContext);
}
