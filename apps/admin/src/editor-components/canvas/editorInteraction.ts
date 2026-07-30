const EDITOR_INTERACTIVE_SELECTOR = [
  '[data-filter-control]',
  '[data-filter-option]',
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  '[role="button"]',
  '[role="checkbox"]',
  '[contenteditable="true"]',
].join(',');

export function isEditorInteractiveTarget(target: EventTarget | null): boolean {
  const candidate = target as { closest?: (selector: string) => unknown } | null;
  return typeof candidate?.closest === 'function'
    && Boolean(candidate.closest(EDITOR_INTERACTIVE_SELECTOR));
}
