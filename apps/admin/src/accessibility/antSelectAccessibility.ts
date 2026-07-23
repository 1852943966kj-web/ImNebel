function normalizedText(value: string | null | undefined): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function comboboxLabel(root: Element, input: HTMLInputElement): string {
  const explicit = normalizedText(input.getAttribute('aria-label'));
  if (explicit) return explicit;
  if (root.closest('.ant-pagination-options')) return '每页显示条数';

  const formItemLabel = normalizedText(
    root.closest('.ant-form-item')?.querySelector('.ant-form-item-label')?.textContent,
  );
  if (formItemLabel) return formItemLabel;

  const placeholder = normalizedText(root.querySelector('.ant-select-selection-placeholder')?.textContent);
  if (placeholder) return placeholder.replace(/^请/, '');

  const selectedValue = normalizedText(root.querySelector('.ant-select-selection-item')?.textContent);
  return selectedValue ? `选择${selectedValue}` : '选择选项';
}

function removeBrokenReference(input: HTMLInputElement, attribute: string): void {
  const targetId = input.getAttribute(attribute);
  if (targetId && !input.ownerDocument.getElementById(targetId)) input.removeAttribute(attribute);
}

function repairCombobox(root: Element): void {
  const input = root.querySelector<HTMLInputElement>('input[role="combobox"]');
  if (!input) return;

  const expanded = root.classList.contains('ant-select-open') ? 'true' : 'false';
  if (input.getAttribute('aria-expanded') !== expanded) input.setAttribute('aria-expanded', expanded);

  const label = comboboxLabel(root, input);
  if (input.getAttribute('aria-label') !== label) input.setAttribute('aria-label', label);

  removeBrokenReference(input, 'aria-owns');
  removeBrokenReference(input, 'aria-controls');
  removeBrokenReference(input, 'aria-activedescendant');
}

export function installAntSelectAccessibilityRepair(document: Document): () => void {
  let scheduled = false;
  const repairAll = () => {
    scheduled = false;
    document.querySelectorAll('.ant-select').forEach(repairCombobox);
  };
  const scheduleRepair = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(repairAll);
  };

  const observer = new MutationObserver(scheduleRepair);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['class', 'aria-owns', 'aria-controls', 'aria-activedescendant'],
    childList: true,
    subtree: true,
  });
  repairAll();

  return () => observer.disconnect();
}
