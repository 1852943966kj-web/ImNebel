import {
  aiHtmlBlockSelector,
  type AiHtmlEditableBlock,
} from '../../packages/schemas/src/ai-html-runtime';

export type AiHtmlEditableAssetSource = {
  html: string;
  styles: string;
  script: string;
};

export type AiHtmlBlockTextChange = {
  editKey: string;
  text: string;
};

export type AiHtmlScopedBlockPatch = {
  blockId: string;
  textChanges?: AiHtmlBlockTextChange[];
  styleDeclarations?: Record<string, string>;
  runtimeAttributes?: Record<string, string>;
};

export type AiHtmlBlockPatchResult = {
  asset: AiHtmlEditableAssetSource;
  changedFiles: Array<keyof AiHtmlEditableAssetSource>;
  blockBefore: string;
  blockAfter: string;
};

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const SAFE_STYLE_PROPERTIES = new Set([
  'background-color',
  'border-color',
  'border-radius',
  'box-shadow',
  'color',
  'font-weight',
  'outline-color',
  'padding',
]);
const UNSAFE_STYLE_VALUE_PATTERN = /url\s*\(|@import|expression\s*\(|javascript:|var\s*\(|[<>]/i;

export function applyAiHtmlScopedBlockPatch(
  asset: AiHtmlEditableAssetSource,
  blocks: AiHtmlEditableBlock[],
  patch: AiHtmlScopedBlockPatch,
): AiHtmlBlockPatchResult {
  assertAsset(asset);
  const blockDefinition = resolveBlockDefinition(blocks, patch.blockId);
  const changedFiles: Array<keyof AiHtmlEditableAssetSource> = [];
  let html = asset.html;
  let styles = asset.styles;
  let script = asset.script;
  const blockBefore = blockOuterHtml(html, blockDefinition.blockId);

  if (patch.textChanges?.length) {
    html = applyTextChanges(html, blockDefinition.blockId, patch.textChanges);
    changedFiles.push('html');
  }
  if (patch.styleDeclarations && Object.keys(patch.styleDeclarations).length > 0) {
    const declarations = normalizeStyleDeclarations(patch.styleDeclarations);
    const selector = aiHtmlBlockSelector(blockDefinition.blockId);
    styles = upsertManagedSection(
      styles,
      'style',
      blockDefinition.blockId,
      `${selector} {\n${declarations.map((item) => `  ${item}`).join('\n')}\n}`,
    );
    changedFiles.push('styles');
  }
  if (patch.runtimeAttributes && Object.keys(patch.runtimeAttributes).length > 0) {
    const attributes = normalizeRuntimeAttributes(patch.runtimeAttributes);
    const selector = serializeForScript(aiHtmlBlockSelector(blockDefinition.blockId));
    const serializedAttributes = serializeForScript(attributes);
    const runtimePatch = `(() => {\n`
      + `  const block = document.querySelector(${selector});\n`
      + `  if (!block) return;\n`
      + `  const attributes = ${serializedAttributes};\n`
      + `  Object.entries(attributes).forEach(([name, value]) => block.setAttribute(name, value));\n`
      + `})();`;
    script = upsertManagedSection(script, 'script', blockDefinition.blockId, runtimePatch);
    changedFiles.push('script');
  }

  if (changedFiles.length === 0) throw new TypeError('block patch must change html, styles, or script');
  const blockAfter = blockOuterHtml(html, blockDefinition.blockId);
  return {
    asset: { html, styles, script },
    changedFiles,
    blockBefore,
    blockAfter,
  };
}

export function captureAiHtmlBlockSnapshots(html: string, blocks: AiHtmlEditableBlock[]) {
  const snapshots: Record<string, string> = {};
  blocks.forEach((block) => {
    resolveBlockDefinition(blocks, block.blockId);
    snapshots[block.blockId] = blockOuterHtml(html, block.blockId);
  });
  return snapshots;
}

function applyTextChanges(html: string, blockId: string, changes: AiHtmlBlockTextChange[]) {
  const template = parseHtmlFragment(html);
  const block = uniqueElement(template.content, aiHtmlBlockSelector(blockId), `block ${blockId}`);
  const seenKeys = new Set<string>();

  changes.forEach((change) => {
    if (!SAFE_ID_PATTERN.test(change.editKey)) throw new TypeError(`editKey ${change.editKey} is invalid`);
    if (seenKeys.has(change.editKey)) throw new TypeError(`editKey ${change.editKey} is duplicated`);
    if (typeof change.text !== 'string' || change.text.length > 1_000 || change.text.includes('\u0000')) {
      throw new TypeError(`text for ${change.editKey} is invalid`);
    }
    seenKeys.add(change.editKey);
    const target = uniqueElement(
      block,
      `[data-ai-edit-key="${change.editKey}"]`,
      `editKey ${change.editKey}`,
    );
    if (target.closest('[data-ai-block-id]') !== block) {
      throw new TypeError(`editKey ${change.editKey} belongs to a nested block`);
    }
    target.textContent = change.text;
  });

  return template.innerHTML;
}

function normalizeStyleDeclarations(input: Record<string, string>) {
  const probe = document.createElement('div').style;
  return Object.entries(input)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([property, value]) => {
      if (!SAFE_STYLE_PROPERTIES.has(property)) throw new TypeError(`style property ${property} is not allowed`);
      if (typeof value !== 'string' || !value.trim() || value.length > 256 || UNSAFE_STYLE_VALUE_PATTERN.test(value)) {
        throw new TypeError(`style value for ${property} is invalid`);
      }
      probe.removeProperty(property);
      probe.setProperty(property, value.trim());
      const normalized = probe.getPropertyValue(property);
      if (!normalized) throw new TypeError(`style value for ${property} is invalid`);
      return `${property}: ${normalized};`;
    });
}

function normalizeRuntimeAttributes(input: Record<string, string>) {
  const attributes: Record<string, string> = {};
  Object.entries(input)
    .sort(([left], [right]) => left.localeCompare(right))
    .forEach(([name, value]) => {
      if (!/^data-ai-[a-z][a-z0-9-]{0,63}$/.test(name)) throw new TypeError(`runtime attribute ${name} is invalid`);
      if (name === 'data-ai-block-id' || name === 'data-ai-edit-key' || name === 'data-ai-query-id') {
        throw new TypeError(`runtime attribute ${name} is protected`);
      }
      if (typeof value !== 'string' || value.length > 256 || /[\u0000-\u001f]/.test(value)) {
        throw new TypeError(`runtime attribute value for ${name} is invalid`);
      }
      attributes[name] = value;
    });
  return attributes;
}

function upsertManagedSection(source: string, kind: 'style' | 'script', blockId: string, content: string) {
  const start = `/* sanqingqi-ai-block-${kind}:${blockId}:start */`;
  const end = `/* sanqingqi-ai-block-${kind}:${blockId}:end */`;
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end);
  if ((startIndex === -1) !== (endIndex === -1) || (startIndex !== -1 && endIndex < startIndex)) {
    throw new TypeError(`managed ${kind} section for ${blockId} is malformed`);
  }
  const section = `${start}\n${content}\n${end}`;
  if (startIndex === -1) return `${source.trimEnd()}\n\n${section}\n`;
  return source.slice(0, startIndex) + section + source.slice(endIndex + end.length);
}

function resolveBlockDefinition(blocks: AiHtmlEditableBlock[], blockId: string) {
  if (!SAFE_ID_PATTERN.test(blockId)) throw new TypeError('blockId is invalid');
  const matches = blocks.filter((block) => block.blockId === blockId);
  if (matches.length !== 1) throw new TypeError(`block ${blockId} must have exactly one manifest definition`);
  const block = matches[0];
  if (block.selector !== aiHtmlBlockSelector(blockId)) {
    throw new TypeError(`block ${blockId} selector does not match its stable blockId`);
  }
  return block;
}

function blockOuterHtml(html: string, blockId: string) {
  const template = parseHtmlFragment(html);
  return uniqueElement(template.content, aiHtmlBlockSelector(blockId), `block ${blockId}`).outerHTML;
}

function parseHtmlFragment(html: string) {
  if (typeof html !== 'string') throw new TypeError('asset html must be a string');
  const parser = new DOMParser();
  const documentNode = parser.parseFromString('<!doctype html><html><body></body></html>', 'text/html');
  const template = documentNode.createElement('template');
  template.innerHTML = html;
  return template;
}

function uniqueElement(root: ParentNode, selector: string, label: string): Element {
  const matches = root.querySelectorAll(selector);
  if (matches.length !== 1) throw new TypeError(`${label} must match exactly one element`);
  return matches[0];
}

function serializeForScript(value: unknown) {
  return JSON.stringify(value)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function assertAsset(asset: AiHtmlEditableAssetSource) {
  if (!asset || typeof asset !== 'object') throw new TypeError('asset is required');
  (['html', 'styles', 'script'] as const).forEach((key) => {
    if (typeof asset[key] !== 'string') throw new TypeError(`asset ${key} must be a string`);
  });
}
