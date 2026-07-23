import {
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
  AI_HTML_LOCAL_PATCH_CONTEXT_MODE,
  AI_HTML_LOCAL_PATCH_MAX_CONTEXT_BYTES,
  AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
  computeAiHtmlLocalPatchContextFingerprint,
  validateAiHtmlEditSessionDescriptor,
  validateAiHtmlLocalPatchContextDescriptor,
  type AiHtmlContractIssue,
  type AiHtmlEditSessionDescriptor,
  type AiHtmlLocalPatchContextDescriptor,
} from '@sanqingqi/schemas';
import {
  parseFragment,
  serializeOuter,
  type DefaultTreeAdapterTypes,
} from 'parse5';

export class AiHtmlLocalPatchContextError extends Error {
  readonly code = 'AI_HTML_LOCAL_PATCH_CONTEXT_INVALID';

  constructor(readonly issues: AiHtmlContractIssue[]) {
    super('AI_HTML_LOCAL_PATCH_CONTEXT_INVALID');
    this.name = 'AiHtmlLocalPatchContextError';
  }
}

export function buildAiHtmlLocalPatchContext(
  sessionInput: AiHtmlEditSessionDescriptor,
  blockId: string,
  nodeId: string | null,
): AiHtmlLocalPatchContextDescriptor {
  const sessionValidation = validateAiHtmlEditSessionDescriptor(sessionInput);
  if (!sessionValidation.ok) {
    throw new AiHtmlLocalPatchContextError(sessionValidation.issues);
  }
  const session = sessionValidation.value;
  const block = session.blocks.find(
    (candidate) => candidate.blockId === blockId,
  );
  if (!block) {
    throw new AiHtmlLocalPatchContextError([
      issue('blockId', 'LOCAL_PATCH_BLOCK_UNKNOWN', '选中区块不存在'),
    ]);
  }
  const selectedNode = nodeId
    ? block.editableNodes.find((node) => node.nodeId === nodeId)
    : null;
  if (nodeId && !selectedNode) {
    throw new AiHtmlLocalPatchContextError([
      issue('nodeId', 'LOCAL_PATCH_NODE_UNKNOWN', '选中节点不属于当前区块'),
    ]);
  }
  const queryIds = new Set(block.dependencies.queryIds);
  const actionIds = new Set([
    ...block.dependencies.sourceActionIds,
    ...block.dependencies.targetActionIds,
  ]);
  const descriptor: AiHtmlLocalPatchContextDescriptor = {
    schemaVersion: AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    mode: AI_HTML_LOCAL_PATCH_CONTEXT_MODE,
    source: {
      assetId: session.asset.assetId,
      assetVersionId: session.asset.assetVersionId,
      bundleFingerprint: session.asset.bundleFingerprint,
      editIndexFingerprint: session.indexFingerprint,
      blockId: block.blockId,
      nodeId,
    },
    block: {
      label: block.label,
      kind: block.kind,
      htmlFragment: selectedBlockFragment(session.document.html, block.blockId),
      editableNodes: block.editableNodes.map((node) => ({
        nodeId: node.nodeId,
        role: node.role,
        editKey: node.editKey,
        tagName: node.tagName,
        textPreview: node.textPreview,
      })),
      queryDependencies: session.queryDependencies.filter((query) =>
        queryIds.has(query.queryId),
      ),
      interactionDependencies: session.interactionDependencies.filter(
        (action) => actionIds.has(action.actionId),
      ),
    },
    policy: {
      scope: 'selected_block',
      wholeDocumentIncluded: false,
      realDataIncluded: false,
      trustedRuntimeIncluded: false,
      allowedOperations: ['replace_text', 'set_block_style'],
      allowedStyleProperties: [...AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES],
      protectedOperations: ['remove_query_binding', 'rebind_query'],
    },
    contextFingerprint: '',
  };
  descriptor.contextFingerprint =
    computeAiHtmlLocalPatchContextFingerprint(descriptor);
  if (
    new TextEncoder().encode(JSON.stringify(descriptor)).byteLength >
    AI_HTML_LOCAL_PATCH_MAX_CONTEXT_BYTES
  ) {
    throw new AiHtmlLocalPatchContextError([
      issue(
        '',
        'LOCAL_PATCH_CONTEXT_BUDGET_EXCEEDED',
        '局部上下文超过字节预算',
      ),
    ]);
  }
  const validation = validateAiHtmlLocalPatchContextDescriptor(descriptor);
  if (!validation.ok) throw new AiHtmlLocalPatchContextError(validation.issues);
  return validation.value;
}

function selectedBlockFragment(html: string, blockId: string): string {
  const source = parseFragment(html);
  const matches: DefaultTreeAdapterTypes.Element[] = [];
  collectBlockMatches(source.childNodes, blockId, matches);
  if (matches.length !== 1) {
    throw new AiHtmlLocalPatchContextError([
      issue(
        'document.html',
        'LOCAL_PATCH_BLOCK_DOM_MISMATCH',
        '选中区块无法稳定定位',
      ),
    ]);
  }
  const clone = parseFragment(serializeOuter(matches[0]));
  const root = clone.childNodes.find(isElement);
  if (!root) {
    throw new AiHtmlLocalPatchContextError([
      issue(
        'document.html',
        'LOCAL_PATCH_BLOCK_DOM_MISMATCH',
        '选中区块无法序列化',
      ),
    ]);
  }
  pruneNestedBlocks(root.childNodes, blockId);
  return serializeOuter(root);
}

function collectBlockMatches(
  nodes: DefaultTreeAdapterTypes.ChildNode[],
  blockId: string,
  matches: DefaultTreeAdapterTypes.Element[],
): void {
  nodes.forEach((node) => {
    if (!isElement(node)) return;
    if (attributeValue(node, 'data-ai-block-id') === blockId) {
      matches.push(node);
    }
    collectBlockMatches(node.childNodes, blockId, matches);
  });
}

function pruneNestedBlocks(
  nodes: DefaultTreeAdapterTypes.ChildNode[],
  selectedBlockId: string,
): void {
  nodes.forEach((node) => {
    if (!isElement(node)) return;
    const nestedBlockId = attributeValue(node, 'data-ai-block-id');
    if (nestedBlockId && nestedBlockId !== selectedBlockId) {
      node.childNodes.splice(0, node.childNodes.length);
      return;
    }
    pruneNestedBlocks(node.childNodes, selectedBlockId);
  });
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

function issue(
  path: string,
  code: string,
  message: string,
): AiHtmlContractIssue {
  return { path, code, message };
}
