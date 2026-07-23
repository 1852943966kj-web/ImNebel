import {
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
  aiHtmlBlockSelector,
  aiHtmlSecureAssetBundleFingerprintInput,
  stableFingerprint,
  validateAiHtmlLocalPatchProposalDescriptor,
  validateAiHtmlSecureAssetBundle,
  type AiHtmlLocalPatchProposalDescriptor,
  type AiHtmlSecureAssetBundle,
} from '@sanqingqi/schemas';
import {
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
} from 'parse5';

export type AiHtmlLocalPatchApplyDiff = {
  schemaVersion: 1;
  patchFingerprint: string;
  sourceBundleFingerprint: string;
  targetBundleFingerprint: string;
  changedFiles: Array<'html' | 'styles'>;
  changedBlockIds: string[];
  blockBefore: string;
  blockAfter: string;
  fileFingerprints: {
    html: { before: string; after: string };
    styles: { before: string; after: string };
  };
};

export type AiHtmlLocalPatchApplyResult = {
  bundle: AiHtmlSecureAssetBundle;
  diff: AiHtmlLocalPatchApplyDiff;
};

export class AiHtmlLocalPatchApplyError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AiHtmlLocalPatchApplyError';
  }
}

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const ALLOWED_STYLE_PROPERTIES = new Set<string>(
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
);
const UNSAFE_STYLE_VALUE_PATTERN =
  /url\s*\(|@import|expression\s*\(|javascript:|var\s*\(|[<>{};]/i;

function hasDisallowedControlCharacter(
  value: string,
  options?: { allowWhitespace?: boolean },
) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    const allowedWhitespace =
      options?.allowWhitespace === true && (code === 9 || code === 10 || code === 13);
    if (!allowedWhitespace && (code < 32 || code === 127)) return true;
  }
  return false;
}

export function applyAiHtmlLocalPatchToBundle(
  bundle: AiHtmlSecureAssetBundle,
  proposal: AiHtmlLocalPatchProposalDescriptor,
): AiHtmlLocalPatchApplyResult {
  const bundleValidation = validateAiHtmlSecureAssetBundle(bundle);
  if (!bundleValidation.ok) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_BUNDLE_INVALID');
  }
  const proposalValidation =
    validateAiHtmlLocalPatchProposalDescriptor(proposal);
  if (!proposalValidation.ok) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_PROPOSAL_INVALID');
  }
  proposal = proposalValidation.value;
  if (!proposal.impact.applicable) {
    throw new AiHtmlLocalPatchApplyError(
      'AI_HTML_LOCAL_PATCH_PROPOSAL_NOT_APPLICABLE',
    );
  }
  if (proposal.source.bundleFingerprint !== bundle.fingerprints.bundle) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_SOURCE_CHANGED');
  }

  const blockId = proposal.source.blockId;
  if (!SAFE_ID_PATTERN.test(blockId)) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_BLOCK_INVALID');
  }

  const blockBefore = blockOuterHtml(bundle.html, blockId);
  const changedFiles: Array<'html' | 'styles'> = [];
  let html = bundle.html;
  let styles = bundle.styles;

  if (proposal.patch.textChanges.length) {
    const nextHtml = applyTextChanges(
      html,
      blockId,
      proposal.patch.textChanges,
    );
    if (nextHtml !== html) {
      html = nextHtml;
      changedFiles.push('html');
    }
  }

  if (proposal.patch.styleDeclarations.length) {
    const nextStyles = upsertManagedStyleSection(
      styles,
      blockId,
      proposal.patch.styleDeclarations,
    );
    if (nextStyles !== styles) {
      styles = nextStyles;
      changedFiles.push('styles');
    }
  }

  if (!changedFiles.length) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_NO_EFFECT');
  }

  const blockAfter = blockOuterHtml(html, blockId);
  const patchedBundle = withRecomputedFingerprints(bundleValidation.value, {
    html,
    styles,
    patchFingerprint: proposal.patchFingerprint,
  });
  const patchedValidation = validateAiHtmlSecureAssetBundle(patchedBundle);
  if (!patchedValidation.ok) {
    throw new AiHtmlLocalPatchApplyError(
      'AI_HTML_LOCAL_PATCH_PATCHED_BUNDLE_INVALID',
    );
  }

  return {
    bundle: patchedValidation.value,
    diff: {
      schemaVersion: 1,
      patchFingerprint: proposal.patchFingerprint,
      sourceBundleFingerprint: bundle.fingerprints.bundle,
      targetBundleFingerprint: patchedValidation.value.fingerprints.bundle,
      changedFiles,
      changedBlockIds: [blockId],
      blockBefore,
      blockAfter,
      fileFingerprints: {
        html: {
          before: bundle.fingerprints.html,
          after: patchedValidation.value.fingerprints.html,
        },
        styles: {
          before: bundle.fingerprints.styles,
          after: patchedValidation.value.fingerprints.styles,
        },
      },
    },
  };
}

function withRecomputedFingerprints(
  source: AiHtmlSecureAssetBundle,
  input: { html: string; styles: string; patchFingerprint: string },
): AiHtmlSecureAssetBundle {
  const bundle: AiHtmlSecureAssetBundle = {
    ...source,
    html: input.html,
    styles: input.styles,
    fingerprints: {
      candidate: stableFingerprint({
        sourceBundleFingerprint: source.fingerprints.bundle,
        patchFingerprint: input.patchFingerprint,
      }),
      html: stableFingerprint(input.html),
      styles: stableFingerprint(input.styles),
      interactionPlan: stableFingerprint(source.interactionPlan),
      trustedRuntime: stableFingerprint(source.trustedRuntime),
      manifest: stableFingerprint(source.manifest),
      csp: stableFingerprint(source.csp),
      bundle: '',
    },
  };
  bundle.fingerprints.bundle = stableFingerprint(
    aiHtmlSecureAssetBundleFingerprintInput(bundle),
  );
  return bundle;
}

function applyTextChanges(
  html: string,
  blockId: string,
  changes: AiHtmlLocalPatchProposalDescriptor['patch']['textChanges'],
): string {
  const fragment = parseHtml(html);
  const block = uniqueBlock(fragment, blockId);
  const seen = new Set<string>();
  changes.forEach((change) => {
    if (!SAFE_ID_PATTERN.test(change.editKey) || seen.has(change.editKey)) {
      throw new AiHtmlLocalPatchApplyError(
        'AI_HTML_LOCAL_PATCH_TEXT_CHANGE_INVALID',
      );
    }
    seen.add(change.editKey);
    if (
      typeof change.text !== 'string' ||
      change.text.length > 1_000 ||
      hasDisallowedControlCharacter(change.text, { allowWhitespace: true })
    ) {
      throw new AiHtmlLocalPatchApplyError(
        'AI_HTML_LOCAL_PATCH_TEXT_CHANGE_INVALID',
      );
    }
    const target = uniqueEditableNode(block, blockId, change.editKey);
    replaceElementText(target, change.text);
  });
  return serialize(fragment);
}

function upsertManagedStyleSection(
  styles: string,
  blockId: string,
  declarations: AiHtmlLocalPatchProposalDescriptor['patch']['styleDeclarations'],
): string {
  const normalized = declarations
    .map((declaration) => {
      if (!ALLOWED_STYLE_PROPERTIES.has(declaration.property)) {
        throw new AiHtmlLocalPatchApplyError(
          'AI_HTML_LOCAL_PATCH_STYLE_DECLARATION_INVALID',
        );
      }
      const value = String(declaration.value ?? '').trim();
      if (
        !value ||
        value.length > 256 ||
        UNSAFE_STYLE_VALUE_PATTERN.test(value) ||
        hasDisallowedControlCharacter(value)
      ) {
        throw new AiHtmlLocalPatchApplyError(
          'AI_HTML_LOCAL_PATCH_STYLE_DECLARATION_INVALID',
        );
      }
      return { property: declaration.property, value };
    })
    .sort((left, right) => left.property.localeCompare(right.property))
    .map((item) => `  ${item.property}: ${item.value};`);
  const selector = aiHtmlBlockSelector(blockId);
  const section = `${selector} {\n${normalized.join('\n')}\n}`;
  return upsertManagedSection(styles, 'style', blockId, section);
}

function upsertManagedSection(
  source: string,
  kind: 'style',
  blockId: string,
  content: string,
): string {
  const start = `/* sanqingqi-ai-block-${kind}:${blockId}:start */`;
  const end = `/* sanqingqi-ai-block-${kind}:${blockId}:end */`;
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end);
  if (
    (startIndex === -1) !== (endIndex === -1) ||
    (startIndex !== -1 && endIndex < startIndex)
  ) {
    throw new AiHtmlLocalPatchApplyError(
      'AI_HTML_LOCAL_PATCH_MANAGED_SECTION_INVALID',
    );
  }
  const section = `${start}\n${content}\n${end}`;
  if (startIndex === -1) return `${source.trimEnd()}\n\n${section}\n`;
  return source.slice(0, startIndex) + section + source.slice(endIndex + end.length);
}

function parseHtml(html: string): DefaultTreeAdapterTypes.DocumentFragment {
  if (typeof html !== 'string' || !html.trim()) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_HTML_INVALID');
  }
  return parseFragment(html);
}

function blockOuterHtml(html: string, blockId: string): string {
  const fragment = parseHtml(html);
  return serialize(uniqueBlock(fragment, blockId));
}

function uniqueBlock(
  fragment: DefaultTreeAdapterTypes.DocumentFragment,
  blockId: string,
): DefaultTreeAdapterTypes.Element {
  const matches: DefaultTreeAdapterTypes.Element[] = [];
  walkElements(fragment.childNodes, (element) => {
    if (attributeValue(element, 'data-ai-block-id') === blockId) {
      matches.push(element);
    }
    return true;
  });
  if (matches.length !== 1) {
    throw new AiHtmlLocalPatchApplyError('AI_HTML_LOCAL_PATCH_BLOCK_NOT_FOUND');
  }
  return matches[0];
}

function uniqueEditableNode(
  block: DefaultTreeAdapterTypes.Element,
  blockId: string,
  editKey: string,
): DefaultTreeAdapterTypes.Element {
  const matches: DefaultTreeAdapterTypes.Element[] = [];
  walkElements(block.childNodes, (element) => {
    const nestedBlockId = attributeValue(element, 'data-ai-block-id');
    if (nestedBlockId && nestedBlockId !== blockId) return false;
    if (attributeValue(element, 'data-ai-edit-key') === editKey) {
      matches.push(element);
    }
    return true;
  });
  if (matches.length !== 1) {
    throw new AiHtmlLocalPatchApplyError(
      'AI_HTML_LOCAL_PATCH_EDIT_NODE_NOT_FOUND',
    );
  }
  return matches[0];
}

function walkElements(
  nodes: DefaultTreeAdapterTypes.ChildNode[],
  visitor: (element: DefaultTreeAdapterTypes.Element) => boolean,
): void {
  nodes.forEach((node) => {
    if (!isElement(node)) return;
    const shouldDescend = visitor(node);
    if (shouldDescend) walkElements(node.childNodes, visitor);
  });
}

function replaceElementText(
  element: DefaultTreeAdapterTypes.Element,
  text: string,
): void {
  const textNode = {
    nodeName: '#text',
    value: text,
    parentNode: element,
  } as DefaultTreeAdapterTypes.TextNode;
  element.childNodes = [textNode];
}

function attributeValue(
  element: DefaultTreeAdapterTypes.Element,
  name: string,
): string | null {
  const attribute = element.attrs.find(
    (candidate) => candidate.name.toLowerCase() === name,
  );
  return attribute ? attribute.value.trim() : null;
}

function isElement(
  node: DefaultTreeAdapterTypes.ChildNode,
): node is DefaultTreeAdapterTypes.Element {
  return 'tagName' in node;
}
