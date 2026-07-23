import {
  AI_HTML_EDIT_ASSET_SOURCE,
  AI_HTML_EDIT_SESSION_MODE,
  AI_HTML_EDIT_SESSION_SCHEMA_VERSION,
  computeAiHtmlEditIndexFingerprint,
  validateAiHtmlEditSessionDescriptor,
  type AiHtmlContractIssue,
  type AiHtmlEditBlockIndex,
  type AiHtmlEditBlockTreeNode,
  type AiHtmlEditSessionDescriptor,
  type AiHtmlSecureAssetBundle,
} from '@sanqingqi/schemas';
import {
  parseFragment,
  type DefaultTreeAdapterTypes,
  type ParserError,
} from 'parse5';

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const MAX_TEXT_PREVIEW = 160;

export type AiHtmlEditIndexInput = {
  assetId: string;
  assetName: string;
  assetStatus: 'editable';
  assetVersionId: string;
  assetVersionNo: number;
  isCurrentVersion: boolean;
  semanticModelVersionId: string;
  bundle: AiHtmlSecureAssetBundle;
};

type MutableBlock = AiHtmlEditBlockIndex;

export class AiHtmlEditIndexError extends Error {
  readonly code = 'AI_HTML_EDIT_INDEX_INVALID';

  constructor(readonly issues: AiHtmlContractIssue[]) {
    super('AI_HTML_EDIT_INDEX_INVALID');
    this.name = 'AiHtmlEditIndexError';
  }
}

export function buildAiHtmlEditSessionDescriptor(
  input: AiHtmlEditIndexInput,
): AiHtmlEditSessionDescriptor {
  const issues: AiHtmlContractIssue[] = [];
  const parseErrors: ParserError[] = [];
  const fragment = parseFragment(input.bundle.html, {
    sourceCodeLocationInfo: true,
    onParseError: (error) => parseErrors.push(error),
  });
  parseErrors.forEach((error) =>
    issues.push({
      path: htmlPath(error.startLine, error.startCol),
      code: 'EDIT_HTML_PARSE_ERROR',
      message: '正式资产 HTML 不能建立稳定 DOM 映射',
    }),
  );

  const manifestBlocks = new Map(
    input.bundle.manifest.blocks.map((block) => [block.blockId, block]),
  );
  const blocks = new Map<string, MutableBlock>();
  const blockElements = new Map<string, DefaultTreeAdapterTypes.Element>();
  const editKeys = new Map<string, Set<string>>();
  const orderedBlockIds: string[] = [];

  const walk = (
    nodes: DefaultTreeAdapterTypes.ChildNode[],
    nearestBlockId: string | null,
  ) => {
    nodes.forEach((node) => {
      if (!isElement(node)) return;
      let ownerBlockId = nearestBlockId;
      const rawBlockId = attributeValue(node, 'data-ai-block-id');
      if (rawBlockId !== null) {
        ownerBlockId = null;
        if (!SAFE_ID_PATTERN.test(rawBlockId)) {
          issues.push(
            indexIssue(node, 'EDIT_BLOCK_ID_INVALID', '区块标识格式无效'),
          );
        } else if (!manifestBlocks.has(rawBlockId)) {
          issues.push(
            indexIssue(
              node,
              'EDIT_BLOCK_NOT_IN_MANIFEST',
              'DOM 区块未在正式 manifest 中声明',
            ),
          );
        } else if (blocks.has(rawBlockId)) {
          issues.push(
            indexIssue(
              node,
              'EDIT_BLOCK_DOM_DUPLICATE',
              '同一正式区块在 DOM 中出现多次',
            ),
          );
        } else {
          const definition = manifestBlocks.get(rawBlockId)!;
          const parentBlockId =
            nearestBlockId && blocks.has(nearestBlockId)
              ? nearestBlockId
              : null;
          const block: MutableBlock = {
            blockId: rawBlockId,
            label: definition.label,
            kind: definition.kind,
            selector: blockSelector(rawBlockId),
            parentBlockId,
            childBlockIds: [],
            depth: parentBlockId
              ? (blocks.get(parentBlockId)?.depth ?? -1) + 1
              : 0,
            order: orderedBlockIds.length,
            editableNodes: [
              {
                nodeId: 'block:' + rawBlockId,
                role: 'block_root',
                blockId: rawBlockId,
                editKey: null,
                scope: 'root',
                selector: blockSelector(rawBlockId),
                tagName: node.tagName.toLowerCase(),
                textPreview: null,
              },
            ],
            dependencies: emptyDependencies(),
          };
          blocks.set(rawBlockId, block);
          blockElements.set(rawBlockId, node);
          editKeys.set(rawBlockId, new Set());
          orderedBlockIds.push(rawBlockId);
          if (parentBlockId) {
            blocks.get(parentBlockId)?.childBlockIds.push(rawBlockId);
          }
          ownerBlockId = rawBlockId;
        }
      }

      const editKey = attributeValue(node, 'data-ai-edit-key');
      if (editKey !== null) {
        indexEditableNode(
          node,
          editKey,
          ownerBlockId,
          blocks,
          blockElements,
          editKeys,
          issues,
        );
      }
      walk(node.childNodes, ownerBlockId);
    });
  };
  walk(fragment.childNodes, null);

  manifestBlocks.forEach((_definition, blockId) => {
    if (!blocks.has(blockId)) {
      issues.push({
        path: 'manifest.blocks.' + blockId,
        code: 'EDIT_BLOCK_DOM_MISSING',
        message: 'manifest 区块在正式 HTML 中不存在',
      });
    }
  });
  if (issues.length) throw new AiHtmlEditIndexError(issues);

  const queryDependencies = input.bundle.manifest.queryBindings
    .map((binding) => ({
      queryId: binding.queryId,
      blockIds: input.bundle.manifest.blocks
        .filter((block) => block.queryIds.includes(binding.queryId))
        .map((block) => block.blockId)
        .sort(compareText),
      source: binding.source,
      fieldCodes: uniqueSorted([
        ...binding.fields,
        ...binding.dimensions,
        ...binding.measures.map((measure) => measure.field),
        ...binding.defaultFilters.map((filter) => filter.field),
        ...(binding.sort ?? []).map((sort) => sort.field),
      ]),
      measureAliases: uniqueSorted(
        binding.measures.map((measure) => measure.alias),
      ),
    }))
    .sort((left, right) => compareText(left.queryId, right.queryId));
  const interactionDependencies = input.bundle.interactionPlan.actions
    .map((action) => ({
      actionId: action.actionId,
      operation: action.operation,
      sourceBlockId: action.sourceBlockId,
      targetBlockIds: [...action.targetBlockIds].sort(compareText),
      queryId: action.queryId ?? null,
      field: action.field ?? null,
    }))
    .sort((left, right) => compareText(left.actionId, right.actionId));

  orderedBlockIds.forEach((blockId) => {
    const block = blocks.get(blockId)!;
    const queryIds = uniqueSorted(
      input.bundle.manifest.blocks.find((item) => item.blockId === blockId)
        ?.queryIds ?? [],
    );
    const relatedActions = interactionDependencies.filter(
      (action) =>
        action.sourceBlockId === blockId ||
        action.targetBlockIds.includes(blockId),
    );
    const linkedBlockIds = new Set<string>();
    relatedActions.forEach((action) => {
      if (
        action.sourceBlockId !== blockId &&
        action.targetBlockIds.includes(blockId)
      ) {
        linkedBlockIds.add(action.sourceBlockId);
      }
      if (action.sourceBlockId === blockId) {
        action.targetBlockIds.forEach((targetBlockId) => {
          if (targetBlockId !== blockId) linkedBlockIds.add(targetBlockId);
        });
      }
    });
    block.dependencies = {
      queryIds,
      fieldCodes: uniqueSorted([
        ...queryDependencies
          .filter((query) => queryIds.includes(query.queryId))
          .flatMap((query) => query.fieldCodes),
        ...relatedActions.flatMap((action) =>
          action.field ? [action.field] : [],
        ),
      ]),
      sourceActionIds: uniqueSorted(
        interactionDependencies
          .filter((action) => action.sourceBlockId === blockId)
          .map((action) => action.actionId),
      ),
      targetActionIds: uniqueSorted(
        interactionDependencies
          .filter((action) => action.targetBlockIds.includes(blockId))
          .map((action) => action.actionId),
      ),
      linkedBlockIds: [...linkedBlockIds].sort(compareText),
    };
  });

  const flatBlocks = orderedBlockIds.map((blockId) => blocks.get(blockId)!);
  const blockTree = buildTree(flatBlocks);
  const descriptor: AiHtmlEditSessionDescriptor = {
    schemaVersion: AI_HTML_EDIT_SESSION_SCHEMA_VERSION,
    mode: AI_HTML_EDIT_SESSION_MODE,
    publishable: false,
    asset: {
      source: AI_HTML_EDIT_ASSET_SOURCE,
      assetId: input.assetId,
      assetName: input.assetName,
      assetStatus: input.assetStatus,
      assetVersionId: input.assetVersionId,
      assetVersionNo: input.assetVersionNo,
      isCurrentVersion: input.isCurrentVersion,
      semanticModelVersionId: input.semanticModelVersionId,
      artifactVersion: input.bundle.manifest.artifactVersion,
      bundleFingerprint: input.bundle.fingerprints.bundle,
    },
    dashboard: {
      dashboardId: input.bundle.manifest.dashboardId,
      viewport: input.bundle.manifest.viewport,
      refreshPolicy: input.bundle.manifest.refreshPolicy,
    },
    document: {
      html: input.bundle.html,
      styles: input.bundle.styles,
      trustedScript: input.bundle.trustedRuntime,
    },
    blocks: flatBlocks,
    blockTree,
    queryDependencies,
    interactionDependencies,
    diagnostics: {
      blockCount: flatBlocks.length,
      rootBlockCount: blockTree.length,
      editableNodeCount: flatBlocks.reduce(
        (total, block) => total + block.editableNodes.length,
        0,
      ),
      queryCount: queryDependencies.length,
      interactionCount: interactionDependencies.length,
      rebuiltFromAssetVersion: true,
    },
    indexFingerprint: '',
  };
  descriptor.indexFingerprint = computeAiHtmlEditIndexFingerprint(descriptor);
  const validation = validateAiHtmlEditSessionDescriptor(descriptor);
  if (!validation.ok) throw new AiHtmlEditIndexError(validation.issues);
  return validation.value;
}

function indexEditableNode(
  element: DefaultTreeAdapterTypes.Element,
  editKey: string,
  ownerBlockId: string | null,
  blocks: Map<string, MutableBlock>,
  blockElements: Map<string, DefaultTreeAdapterTypes.Element>,
  editKeys: Map<string, Set<string>>,
  issues: AiHtmlContractIssue[],
): void {
  if (!ownerBlockId || !blocks.has(ownerBlockId)) {
    issues.push(
      indexIssue(
        element,
        'EDIT_NODE_BLOCK_REQUIRED',
        'data-ai-edit-key 必须归属于正式区块',
      ),
    );
    return;
  }
  if (!SAFE_ID_PATTERN.test(editKey)) {
    issues.push(indexIssue(element, 'EDIT_KEY_INVALID', 'editKey 格式无效'));
    return;
  }
  const keys = editKeys.get(ownerBlockId)!;
  if (keys.has(editKey)) {
    issues.push(
      indexIssue(
        element,
        'EDIT_KEY_DUPLICATE',
        '同一区块中的 editKey 必须唯一',
      ),
    );
    return;
  }
  keys.add(editKey);
  const scope =
    blockElements.get(ownerBlockId) === element ? 'root' : 'descendant';
  blocks.get(ownerBlockId)!.editableNodes.push({
    nodeId: 'edit:' + ownerBlockId + ':' + editKey,
    role: 'text',
    blockId: ownerBlockId,
    editKey,
    scope,
    selector:
      scope === 'root'
        ? rootEditSelector(ownerBlockId, editKey)
        : descendantEditSelector(ownerBlockId, editKey),
    tagName: element.tagName.toLowerCase(),
    textPreview: textPreview(element, ownerBlockId),
  });
}

function buildTree(blocks: AiHtmlEditBlockIndex[]): AiHtmlEditBlockTreeNode[] {
  const nodes = new Map<string, AiHtmlEditBlockTreeNode>(
    blocks.map((block) => [
      block.blockId,
      { blockId: block.blockId, children: [] },
    ]),
  );
  const roots: AiHtmlEditBlockTreeNode[] = [];
  blocks.forEach((block) => {
    const node = nodes.get(block.blockId)!;
    if (!block.parentBlockId) roots.push(node);
    else nodes.get(block.parentBlockId)?.children.push(node);
  });
  return roots;
}

function textPreview(
  element: DefaultTreeAdapterTypes.Element,
  ownerBlockId: string,
): string {
  const values: string[] = [];
  const collect = (nodes: DefaultTreeAdapterTypes.ChildNode[]) => {
    nodes.forEach((node) => {
      if (isElement(node)) {
        const nestedBlockId = attributeValue(node, 'data-ai-block-id');
        if (nestedBlockId && nestedBlockId !== ownerBlockId) return;
        collect(node.childNodes);
      } else if (node.nodeName === '#text') {
        values.push(node.value);
      }
    });
  };
  collect(element.childNodes);
  return values
    .join(' ')
    .normalize('NFKC')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_TEXT_PREVIEW);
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

function indexIssue(
  element: DefaultTreeAdapterTypes.Element,
  code: string,
  message: string,
): AiHtmlContractIssue {
  const location = element.sourceCodeLocation;
  return {
    path: location
      ? htmlPath(location.startLine, location.startCol)
      : 'html<' + element.tagName + '>',
    code,
    message,
  };
}

function htmlPath(line: number, column: number): string {
  return 'html:' + line + ':' + column;
}

function emptyDependencies(): AiHtmlEditBlockIndex['dependencies'] {
  return {
    queryIds: [],
    fieldCodes: [],
    sourceActionIds: [],
    targetActionIds: [],
    linkedBlockIds: [],
  };
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function blockSelector(blockId: string): string {
  return '[data-ai-block-id="' + blockId + '"]';
}

function rootEditSelector(blockId: string, editKey: string): string {
  return blockSelector(blockId) + '[data-ai-edit-key="' + editKey + '"]';
}

function descendantEditSelector(blockId: string, editKey: string): string {
  return blockSelector(blockId) + ' [data-ai-edit-key="' + editKey + '"]';
}
