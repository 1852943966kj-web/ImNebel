import { stableFingerprint } from "./dashboard-sync.js";
import type {
  AiHtmlBlockKind,
  AiHtmlContractIssue,
  AiHtmlRefreshPolicy,
  AiHtmlValidationResult,
  AiHtmlViewport,
} from "./ai-html-runtime.js";
import type { AiHtmlInteractionAction } from "./ai-html-generation.js";

export const AI_HTML_EDIT_SESSION_SCHEMA_VERSION = 1 as const;
export const AI_HTML_EDIT_SESSION_MODE = "edit_index" as const;
export const AI_HTML_EDIT_ASSET_SOURCE = "secure_asset_version" as const;

export type AiHtmlEditAssetReference = {
  source: typeof AI_HTML_EDIT_ASSET_SOURCE;
  assetId: string;
  assetName: string;
  assetStatus: "editable";
  assetVersionId: string;
  assetVersionNo: number;
  isCurrentVersion: boolean;
  semanticModelVersionId: string;
  artifactVersion: string;
  bundleFingerprint: string;
};

export type AiHtmlEditableNodeIndex = {
  nodeId: string;
  role: "block_root" | "text";
  blockId: string;
  editKey: string | null;
  scope: "root" | "descendant";
  selector: string;
  tagName: string;
  textPreview: string | null;
};

export type AiHtmlBlockDependencyIndex = {
  queryIds: string[];
  fieldCodes: string[];
  sourceActionIds: string[];
  targetActionIds: string[];
  linkedBlockIds: string[];
};

export type AiHtmlEditBlockIndex = {
  blockId: string;
  label: string;
  kind: AiHtmlBlockKind;
  selector: string;
  parentBlockId: string | null;
  childBlockIds: string[];
  depth: number;
  order: number;
  editableNodes: AiHtmlEditableNodeIndex[];
  dependencies: AiHtmlBlockDependencyIndex;
};

export type AiHtmlEditBlockTreeNode = {
  blockId: string;
  children: AiHtmlEditBlockTreeNode[];
};

export type AiHtmlQueryDependencyIndex = {
  queryId: string;
  blockIds: string[];
  source: string;
  fieldCodes: string[];
  measureAliases: string[];
};

export type AiHtmlInteractionDependencyIndex = {
  actionId: string;
  operation: AiHtmlInteractionAction["operation"];
  sourceBlockId: string;
  targetBlockIds: string[];
  queryId: string | null;
  field: string | null;
};

export type AiHtmlEditSessionDescriptor = {
  schemaVersion: typeof AI_HTML_EDIT_SESSION_SCHEMA_VERSION;
  mode: typeof AI_HTML_EDIT_SESSION_MODE;
  publishable: false;
  asset: AiHtmlEditAssetReference;
  dashboard: {
    dashboardId: string;
    viewport: AiHtmlViewport;
    refreshPolicy: AiHtmlRefreshPolicy;
  };
  document: {
    html: string;
    styles: string;
    trustedScript: string;
  };
  blocks: AiHtmlEditBlockIndex[];
  blockTree: AiHtmlEditBlockTreeNode[];
  queryDependencies: AiHtmlQueryDependencyIndex[];
  interactionDependencies: AiHtmlInteractionDependencyIndex[];
  diagnostics: {
    blockCount: number;
    rootBlockCount: number;
    editableNodeCount: number;
    queryCount: number;
    interactionCount: number;
    rebuiltFromAssetVersion: true;
  };
  indexFingerprint: string;
};

const ROOT_KEYS = new Set([
  "schemaVersion",
  "mode",
  "publishable",
  "asset",
  "dashboard",
  "document",
  "blocks",
  "blockTree",
  "queryDependencies",
  "interactionDependencies",
  "diagnostics",
  "indexFingerprint",
]);
const ASSET_KEYS = new Set([
  "source",
  "assetId",
  "assetName",
  "assetStatus",
  "assetVersionId",
  "assetVersionNo",
  "isCurrentVersion",
  "semanticModelVersionId",
  "artifactVersion",
  "bundleFingerprint",
]);
const DASHBOARD_KEYS = new Set(["dashboardId", "viewport", "refreshPolicy"]);
const DOCUMENT_KEYS = new Set(["html", "styles", "trustedScript"]);
const BLOCK_KEYS = new Set([
  "blockId",
  "label",
  "kind",
  "selector",
  "parentBlockId",
  "childBlockIds",
  "depth",
  "order",
  "editableNodes",
  "dependencies",
]);
const NODE_KEYS = new Set([
  "nodeId",
  "role",
  "blockId",
  "editKey",
  "scope",
  "selector",
  "tagName",
  "textPreview",
]);
const BLOCK_DEPENDENCY_KEYS = new Set([
  "queryIds",
  "fieldCodes",
  "sourceActionIds",
  "targetActionIds",
  "linkedBlockIds",
]);
const TREE_KEYS = new Set(["blockId", "children"]);
const QUERY_KEYS = new Set([
  "queryId",
  "blockIds",
  "source",
  "fieldCodes",
  "measureAliases",
]);
const ACTION_KEYS = new Set([
  "actionId",
  "operation",
  "sourceBlockId",
  "targetBlockIds",
  "queryId",
  "field",
]);
const DIAGNOSTIC_KEYS = new Set([
  "blockCount",
  "rootBlockCount",
  "editableNodeCount",
  "queryCount",
  "interactionCount",
  "rebuiltFromAssetVersion",
]);
const BLOCK_KINDS = new Set([
  "section",
  "metric",
  "visualization",
  "table",
  "filter",
  "text",
  "decoration",
  "custom",
]);
const OPERATIONS = new Set([
  "set_filter",
  "clear_filter",
  "refresh_query",
  "focus_block",
]);
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const POSITIVE_ID_PATTERN = /^[1-9][0-9]*$/;
const TAG_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_BLOCKS = 256;
const MAX_NODES = 5_000;
const MAX_QUERIES = 128;
const MAX_ACTIONS = 512;

type TreeInfo = {
  parentBlockId: string | null;
  childBlockIds: string[];
  depth: number;
};

export function computeAiHtmlEditIndexFingerprint(
  input: Pick<
    AiHtmlEditSessionDescriptor,
    | "asset"
    | "blocks"
    | "blockTree"
    | "queryDependencies"
    | "interactionDependencies"
  >,
): string {
  return stableFingerprint({
    assetVersionId: input.asset?.assetVersionId,
    bundleFingerprint: input.asset?.bundleFingerprint,
    blocks: input.blocks,
    blockTree: input.blockTree,
    queryDependencies: input.queryDependencies,
    interactionDependencies: input.interactionDependencies,
  });
}

export function validateAiHtmlEditSessionDescriptor(
  input: unknown,
): AiHtmlValidationResult<AiHtmlEditSessionDescriptor> {
  if (!isRecord(input)) {
    return invalid("EDIT_SESSION_OBJECT_REQUIRED", "编辑会话描述必须是对象");
  }
  const issues: AiHtmlContractIssue[] = [];
  rejectUnknown(input, ROOT_KEYS, "", issues);
  exact(
    input.schemaVersion,
    AI_HTML_EDIT_SESSION_SCHEMA_VERSION,
    "schemaVersion",
    "EDIT_SESSION_VERSION_UNSUPPORTED",
    issues,
  );
  exact(
    input.mode,
    AI_HTML_EDIT_SESSION_MODE,
    "mode",
    "EDIT_SESSION_MODE_INVALID",
    issues,
  );
  exact(
    input.publishable,
    false,
    "publishable",
    "EDIT_SESSION_NOT_PUBLISHABLE",
    issues,
  );
  validateAsset(input.asset, issues);
  validateDashboard(input.dashboard, issues);
  validateDocument(input.document, issues);

  const blocks = validateBlocks(input.blocks, issues);
  const tree = validateTree(input.blockTree, issues);
  compareTreeAndBlocks(blocks, tree, issues);
  const queries = validateQueries(input.queryDependencies, blocks, issues);
  const actions = validateActions(
    input.interactionDependencies,
    blocks,
    queries,
    issues,
  );
  validateBlockDependencies(input.blocks, blocks, queries, actions, issues);
  validateDiagnostics(
    input.diagnostics,
    blocks.size,
    tree.rootCount,
    [...blocks.values()].reduce(
      (total, block) => total + block.editableNodes.length,
      0,
    ),
    queries.size,
    actions.size,
    issues,
  );

  if (
    typeof input.indexFingerprint !== "string" ||
    !SHA256_PATTERN.test(input.indexFingerprint)
  ) {
    add(
      issues,
      "indexFingerprint",
      "EDIT_INDEX_FINGERPRINT_INVALID",
      "索引指纹格式无效",
    );
  } else if (
    computeAiHtmlEditIndexFingerprint(
      input as unknown as AiHtmlEditSessionDescriptor,
    ) !== input.indexFingerprint
  ) {
    add(
      issues,
      "indexFingerprint",
      "EDIT_INDEX_FINGERPRINT_MISMATCH",
      "索引内容与指纹不一致",
    );
  }
  return issues.length
    ? { ok: false, issues }
    : { ok: true, value: input as unknown as AiHtmlEditSessionDescriptor };
}

function validateAsset(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(
      issues,
      "asset",
      "EDIT_ASSET_REFERENCE_REQUIRED",
      "正式资产引用不能为空",
    );
    return;
  }
  rejectUnknown(input, ASSET_KEYS, "asset", issues);
  exact(
    input.source,
    AI_HTML_EDIT_ASSET_SOURCE,
    "asset.source",
    "EDIT_FORMAL_ASSET_REQUIRED",
    issues,
  );
  exact(
    input.assetStatus,
    "editable",
    "asset.assetStatus",
    "EDIT_ASSET_STATUS_INVALID",
    issues,
  );
  positiveId(input.assetId, "asset.assetId", issues);
  text(input.assetName, "asset.assetName", 128, issues);
  positiveId(input.assetVersionId, "asset.assetVersionId", issues);
  integer(
    input.assetVersionNo,
    1,
    2_147_483_647,
    "asset.assetVersionNo",
    issues,
  );
  if (typeof input.isCurrentVersion !== "boolean") {
    add(
      issues,
      "asset.isCurrentVersion",
      "EDIT_ASSET_CURRENT_FLAG_INVALID",
      "当前版本标记无效",
    );
  }
  positiveId(
    input.semanticModelVersionId,
    "asset.semanticModelVersionId",
    issues,
  );
  text(input.artifactVersion, "asset.artifactVersion", 128, issues);
  if (
    typeof input.bundleFingerprint !== "string" ||
    !SHA256_PATTERN.test(input.bundleFingerprint)
  ) {
    add(
      issues,
      "asset.bundleFingerprint",
      "EDIT_ASSET_FINGERPRINT_INVALID",
      "正式资产指纹无效",
    );
  }
}

function validateDashboard(
  input: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    add(issues, "dashboard", "EDIT_DASHBOARD_REQUIRED", "仪表盘描述不能为空");
    return;
  }
  rejectUnknown(input, DASHBOARD_KEYS, "dashboard", issues);
  safeId(input.dashboardId, "dashboard.dashboardId", issues);
  if (!isRecord(input.viewport)) {
    add(
      issues,
      "dashboard.viewport",
      "EDIT_VIEWPORT_REQUIRED",
      "视口描述不能为空",
    );
  } else {
    rejectUnknown(
      input.viewport,
      new Set(["width", "height", "responsive", "breakpoints"]),
      "dashboard.viewport",
      issues,
    );
    integer(
      input.viewport.width,
      320,
      10_000,
      "dashboard.viewport.width",
      issues,
    );
    integer(
      input.viewport.height,
      240,
      10_000,
      "dashboard.viewport.height",
      issues,
    );
    if (typeof input.viewport.responsive !== "boolean") {
      add(
        issues,
        "dashboard.viewport.responsive",
        "EDIT_VIEWPORT_RESPONSIVE_INVALID",
        "响应式标记无效",
      );
    }
    if (
      input.viewport.breakpoints !== undefined &&
      !Array.isArray(input.viewport.breakpoints)
    ) {
      add(
        issues,
        "dashboard.viewport.breakpoints",
        "EDIT_VIEWPORT_BREAKPOINTS_INVALID",
        "断点必须是数组",
      );
    }
  }
  if (!isRecord(input.refreshPolicy)) {
    add(
      issues,
      "dashboard.refreshPolicy",
      "EDIT_REFRESH_POLICY_REQUIRED",
      "刷新策略不能为空",
    );
  } else {
    rejectUnknown(
      input.refreshPolicy,
      new Set(["mode", "intervalSeconds"]),
      "dashboard.refreshPolicy",
      issues,
    );
    const mode = String(input.refreshPolicy.mode ?? "");
    if (!["manual", "on_open", "interval"].includes(mode)) {
      add(
        issues,
        "dashboard.refreshPolicy.mode",
        "EDIT_REFRESH_MODE_INVALID",
        "刷新模式无效",
      );
    }
    if (mode === "interval") {
      integer(
        input.refreshPolicy.intervalSeconds,
        30,
        86_400,
        "dashboard.refreshPolicy.intervalSeconds",
        issues,
      );
    }
  }
}

function validateDocument(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(issues, "document", "EDIT_DOCUMENT_REQUIRED", "正式资产文档不能为空");
    return;
  }
  rejectUnknown(input, DOCUMENT_KEYS, "document", issues);
  text(input.html, "document.html", 2 * 1024 * 1024, issues);
  text(input.styles, "document.styles", 1024 * 1024, issues);
  text(input.trustedScript, "document.trustedScript", 512 * 1024, issues);
}

function validateBlocks(
  input: unknown,
  issues: AiHtmlContractIssue[],
): Map<string, AiHtmlEditBlockIndex> {
  const result = new Map<string, AiHtmlEditBlockIndex>();
  const nodeIds = new Set<string>();
  if (!Array.isArray(input) || input.length === 0) {
    add(issues, "blocks", "EDIT_BLOCKS_REQUIRED", "至少需要一个正式区块");
    return result;
  }
  if (input.length > MAX_BLOCKS) {
    add(issues, "blocks", "EDIT_BLOCK_LIMIT_EXCEEDED", "区块数量超过上限");
  }
  input.forEach((raw, index) => {
    const path = "blocks[" + index + "]";
    if (!isRecord(raw)) {
      add(issues, path, "EDIT_BLOCK_OBJECT_REQUIRED", "区块索引必须是对象");
      return;
    }
    rejectUnknown(raw, BLOCK_KEYS, path, issues);
    const blockId = String(raw.blockId ?? "");
    safeId(blockId, path + ".blockId", issues);
    if (result.has(blockId)) {
      add(
        issues,
        path + ".blockId",
        "EDIT_BLOCK_ID_DUPLICATE",
        "区块索引包含重复 blockId",
      );
    } else if (SAFE_ID_PATTERN.test(blockId)) {
      result.set(blockId, raw as unknown as AiHtmlEditBlockIndex);
    }
    text(raw.label, path + ".label", 256, issues);
    if (!BLOCK_KINDS.has(String(raw.kind))) {
      add(issues, path + ".kind", "EDIT_BLOCK_KIND_INVALID", "区块类型无效");
    }
    if (raw.selector !== blockSelector(blockId)) {
      add(
        issues,
        path + ".selector",
        "EDIT_BLOCK_SELECTOR_INVALID",
        "区块选择器必须由 blockId 派生",
      );
    }
    if (
      raw.parentBlockId !== null &&
      !SAFE_ID_PATTERN.test(String(raw.parentBlockId ?? ""))
    ) {
      add(
        issues,
        path + ".parentBlockId",
        "EDIT_BLOCK_PARENT_INVALID",
        "父区块标识无效",
      );
    }
    idArray(raw.childBlockIds, path + ".childBlockIds", issues);
    integer(raw.depth, 0, 255, path + ".depth", issues);
    integer(raw.order, 0, MAX_BLOCKS - 1, path + ".order", issues);
    validateNodes(raw.editableNodes, blockId, path, nodeIds, issues);
    validateDependencyShape(raw.dependencies, path, issues);
  });
  if (nodeIds.size > MAX_NODES) {
    add(issues, "blocks", "EDIT_NODE_LIMIT_EXCEEDED", "可编辑节点数量超过上限");
  }
  return result;
}

function validateNodes(
  input: unknown,
  blockId: string,
  blockPath: string,
  nodeIds: Set<string>,
  issues: AiHtmlContractIssue[],
): void {
  const path = blockPath + ".editableNodes";
  if (!Array.isArray(input) || input.length === 0) {
    add(issues, path, "EDIT_NODES_REQUIRED", "每个区块必须包含根节点映射");
    return;
  }
  input.forEach((raw, index) => {
    const nodePath = path + "[" + index + "]";
    if (!isRecord(raw)) {
      add(
        issues,
        nodePath,
        "EDIT_NODE_OBJECT_REQUIRED",
        "可编辑节点必须是对象",
      );
      return;
    }
    rejectUnknown(raw, NODE_KEYS, nodePath, issues);
    const role = String(raw.role ?? "");
    const editKey = raw.editKey === null ? null : String(raw.editKey ?? "");
    const expectedNodeId =
      role === "block_root"
        ? "block:" + blockId
        : "edit:" + blockId + ":" + (editKey ?? "");
    if (raw.nodeId !== expectedNodeId) {
      add(
        issues,
        nodePath + ".nodeId",
        "EDIT_NODE_ID_INVALID",
        "节点标识必须由区块和 editKey 派生",
      );
    }
    const nodeId = String(raw.nodeId ?? "");
    if (nodeIds.has(nodeId)) {
      add(
        issues,
        nodePath + ".nodeId",
        "EDIT_NODE_ID_DUPLICATE",
        "节点标识重复",
      );
    } else if (nodeId) {
      nodeIds.add(nodeId);
    }
    if (raw.blockId !== blockId) {
      add(
        issues,
        nodePath + ".blockId",
        "EDIT_NODE_BLOCK_MISMATCH",
        "节点与所属区块不一致",
      );
    }
    if (role === "block_root") {
      if (
        index !== 0 ||
        raw.editKey !== null ||
        raw.scope !== "root" ||
        raw.selector !== blockSelector(blockId) ||
        raw.textPreview !== null
      ) {
        add(
          issues,
          nodePath,
          "EDIT_BLOCK_ROOT_NODE_INVALID",
          "区块首个节点必须是唯一根节点映射",
        );
      }
    } else if (role === "text") {
      safeId(editKey, nodePath + ".editKey", issues);
      const scope = String(raw.scope ?? "");
      const expectedSelector =
        scope === "root"
          ? rootEditSelector(blockId, editKey ?? "")
          : descendantEditSelector(blockId, editKey ?? "");
      if (
        !["root", "descendant"].includes(scope) ||
        raw.selector !== expectedSelector
      ) {
        add(
          issues,
          nodePath + ".selector",
          "EDIT_NODE_SELECTOR_INVALID",
          "editKey 选择器无效",
        );
      }
      if (
        typeof raw.textPreview !== "string" ||
        raw.textPreview.length > 160 ||
        hasControls(raw.textPreview, false)
      ) {
        add(
          issues,
          nodePath + ".textPreview",
          "EDIT_NODE_PREVIEW_INVALID",
          "文本预览无效",
        );
      }
    } else {
      add(issues, nodePath + ".role", "EDIT_NODE_ROLE_INVALID", "节点角色无效");
    }
    if (!TAG_PATTERN.test(String(raw.tagName ?? ""))) {
      add(
        issues,
        nodePath + ".tagName",
        "EDIT_NODE_TAG_INVALID",
        "节点标签名无效",
      );
    }
  });
}

function validateDependencyShape(
  input: unknown,
  blockPath: string,
  issues: AiHtmlContractIssue[],
): void {
  const path = blockPath + ".dependencies";
  if (!isRecord(input)) {
    add(
      issues,
      path,
      "EDIT_BLOCK_DEPENDENCIES_REQUIRED",
      "区块依赖索引不能为空",
    );
    return;
  }
  rejectUnknown(input, BLOCK_DEPENDENCY_KEYS, path, issues);
  idArray(input.queryIds, path + ".queryIds", issues);
  fieldArray(input.fieldCodes, path + ".fieldCodes", issues);
  idArray(input.sourceActionIds, path + ".sourceActionIds", issues);
  idArray(input.targetActionIds, path + ".targetActionIds", issues);
  idArray(input.linkedBlockIds, path + ".linkedBlockIds", issues);
}

function validateTree(
  input: unknown,
  issues: AiHtmlContractIssue[],
): { entries: Map<string, TreeInfo>; rootCount: number } {
  const entries = new Map<string, TreeInfo>();
  if (!Array.isArray(input) || input.length === 0) {
    add(issues, "blockTree", "EDIT_BLOCK_TREE_REQUIRED", "区块树不能为空");
    return { entries, rootCount: 0 };
  }
  const visit = (
    raw: unknown,
    parentBlockId: string | null,
    depth: number,
    path: string,
  ) => {
    if (!isRecord(raw)) {
      add(issues, path, "EDIT_TREE_NODE_REQUIRED", "区块树节点必须是对象");
      return;
    }
    rejectUnknown(raw, TREE_KEYS, path, issues);
    const blockId = String(raw.blockId ?? "");
    safeId(blockId, path + ".blockId", issues);
    if (entries.has(blockId)) {
      add(
        issues,
        path + ".blockId",
        "EDIT_TREE_BLOCK_DUPLICATE",
        "区块树包含重复区块",
      );
      return;
    }
    if (!Array.isArray(raw.children)) {
      add(
        issues,
        path + ".children",
        "EDIT_TREE_CHILDREN_REQUIRED",
        "子区块必须是数组",
      );
      return;
    }
    entries.set(blockId, {
      parentBlockId,
      childBlockIds: raw.children
        .filter(isRecord)
        .map((child) => String(child.blockId ?? "")),
      depth,
    });
    raw.children.forEach((child, index) =>
      visit(child, blockId, depth + 1, path + ".children[" + index + "]"),
    );
  };
  input.forEach((raw, index) =>
    visit(raw, null, 0, "blockTree[" + index + "]"),
  );
  return { entries, rootCount: input.length };
}

function compareTreeAndBlocks(
  blocks: Map<string, AiHtmlEditBlockIndex>,
  tree: { entries: Map<string, TreeInfo> },
  issues: AiHtmlContractIssue[],
): void {
  if (
    blocks.size !== tree.entries.size ||
    [...blocks.keys()].some((blockId) => !tree.entries.has(blockId))
  ) {
    add(
      issues,
      "blockTree",
      "EDIT_TREE_BLOCK_SET_MISMATCH",
      "区块树与扁平索引不一致",
    );
  }
  blocks.forEach((block, blockId) => {
    const treeInfo = tree.entries.get(blockId);
    if (!treeInfo) return;
    if (
      block.parentBlockId !== treeInfo.parentBlockId ||
      block.depth !== treeInfo.depth ||
      !sameArray(block.childBlockIds, treeInfo.childBlockIds)
    ) {
      add(
        issues,
        "blocks." + blockId,
        "EDIT_TREE_MAPPING_MISMATCH",
        "区块父子映射与树结构不一致",
      );
    }
  });
}

function validateQueries(
  input: unknown,
  blocks: Map<string, AiHtmlEditBlockIndex>,
  issues: AiHtmlContractIssue[],
): Map<string, AiHtmlQueryDependencyIndex> {
  const result = new Map<string, AiHtmlQueryDependencyIndex>();
  if (!Array.isArray(input)) {
    add(
      issues,
      "queryDependencies",
      "EDIT_QUERY_DEPENDENCIES_REQUIRED",
      "查询依赖索引必须是数组",
    );
    return result;
  }
  if (input.length > MAX_QUERIES) {
    add(
      issues,
      "queryDependencies",
      "EDIT_QUERY_LIMIT_EXCEEDED",
      "查询依赖数量超过上限",
    );
  }
  input.forEach((raw, index) => {
    const path = "queryDependencies[" + index + "]";
    if (!isRecord(raw)) {
      add(
        issues,
        path,
        "EDIT_QUERY_DEPENDENCY_OBJECT_REQUIRED",
        "查询依赖必须是对象",
      );
      return;
    }
    rejectUnknown(raw, QUERY_KEYS, path, issues);
    const queryId = String(raw.queryId ?? "");
    safeId(queryId, path + ".queryId", issues);
    if (result.has(queryId)) {
      add(
        issues,
        path + ".queryId",
        "EDIT_QUERY_ID_DUPLICATE",
        "查询依赖包含重复 queryId",
      );
    } else if (SAFE_ID_PATTERN.test(queryId)) {
      result.set(queryId, raw as unknown as AiHtmlQueryDependencyIndex);
    }
    referenceArray(raw.blockIds, blocks, path + ".blockIds", issues);
    field(raw.source, path + ".source", issues);
    fieldArray(raw.fieldCodes, path + ".fieldCodes", issues);
    idArray(raw.measureAliases, path + ".measureAliases", issues);
  });
  return result;
}

function validateActions(
  input: unknown,
  blocks: Map<string, AiHtmlEditBlockIndex>,
  queries: Map<string, AiHtmlQueryDependencyIndex>,
  issues: AiHtmlContractIssue[],
): Map<string, AiHtmlInteractionDependencyIndex> {
  const result = new Map<string, AiHtmlInteractionDependencyIndex>();
  if (!Array.isArray(input)) {
    add(
      issues,
      "interactionDependencies",
      "EDIT_INTERACTION_DEPENDENCIES_REQUIRED",
      "交互依赖索引必须是数组",
    );
    return result;
  }
  if (input.length > MAX_ACTIONS) {
    add(
      issues,
      "interactionDependencies",
      "EDIT_INTERACTION_LIMIT_EXCEEDED",
      "交互依赖数量超过上限",
    );
  }
  input.forEach((raw, index) => {
    const path = "interactionDependencies[" + index + "]";
    if (!isRecord(raw)) {
      add(
        issues,
        path,
        "EDIT_INTERACTION_OBJECT_REQUIRED",
        "交互依赖必须是对象",
      );
      return;
    }
    rejectUnknown(raw, ACTION_KEYS, path, issues);
    const actionId = String(raw.actionId ?? "");
    safeId(actionId, path + ".actionId", issues);
    if (result.has(actionId)) {
      add(
        issues,
        path + ".actionId",
        "EDIT_ACTION_ID_DUPLICATE",
        "交互依赖包含重复 actionId",
      );
    } else if (SAFE_ID_PATTERN.test(actionId)) {
      result.set(actionId, raw as unknown as AiHtmlInteractionDependencyIndex);
    }
    if (!OPERATIONS.has(String(raw.operation))) {
      add(
        issues,
        path + ".operation",
        "EDIT_INTERACTION_OPERATION_INVALID",
        "交互操作无效",
      );
    }
    reference(raw.sourceBlockId, blocks, path + ".sourceBlockId", issues);
    referenceArray(
      raw.targetBlockIds,
      blocks,
      path + ".targetBlockIds",
      issues,
    );
    if (raw.queryId !== null) {
      reference(raw.queryId, queries, path + ".queryId", issues);
    }
    if (raw.field !== null) field(raw.field, path + ".field", issues);
  });
  return result;
}

function validateBlockDependencies(
  input: unknown,
  blocks: Map<string, AiHtmlEditBlockIndex>,
  queries: Map<string, AiHtmlQueryDependencyIndex>,
  actions: Map<string, AiHtmlInteractionDependencyIndex>,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input)) return;
  input.forEach((raw, index) => {
    if (!isRecord(raw) || !isRecord(raw.dependencies)) return;
    const path = "blocks[" + index + "].dependencies";
    referenceArray(
      raw.dependencies.queryIds,
      queries,
      path + ".queryIds",
      issues,
    );
    referenceArray(
      raw.dependencies.sourceActionIds,
      actions,
      path + ".sourceActionIds",
      issues,
    );
    referenceArray(
      raw.dependencies.targetActionIds,
      actions,
      path + ".targetActionIds",
      issues,
    );
    referenceArray(
      raw.dependencies.linkedBlockIds,
      blocks,
      path + ".linkedBlockIds",
      issues,
    );
  });
}

function validateDiagnostics(
  input: unknown,
  blockCount: number,
  rootBlockCount: number,
  editableNodeCount: number,
  queryCount: number,
  interactionCount: number,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    add(issues, "diagnostics", "EDIT_DIAGNOSTICS_REQUIRED", "索引诊断不能为空");
    return;
  }
  rejectUnknown(input, DIAGNOSTIC_KEYS, "diagnostics", issues);
  const expected: Record<string, number> = {
    blockCount,
    rootBlockCount,
    editableNodeCount,
    queryCount,
    interactionCount,
  };
  Object.entries(expected).forEach(([key, value]) => {
    if (input[key] !== value) {
      add(
        issues,
        "diagnostics." + key,
        "EDIT_DIAGNOSTIC_COUNT_MISMATCH",
        "诊断计数与索引内容不一致",
      );
    }
  });
  exact(
    input.rebuiltFromAssetVersion,
    true,
    "diagnostics.rebuiltFromAssetVersion",
    "EDIT_INDEX_REBUILD_MARKER_REQUIRED",
    issues,
  );
}

function idArray(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input)) {
    add(issues, path, "EDIT_ID_ARRAY_REQUIRED", "标识集合必须是数组");
    return;
  }
  const seen = new Set<string>();
  input.forEach((value, index) => {
    safeId(value, path + "[" + index + "]", issues);
    const normalized = String(value ?? "");
    if (seen.has(normalized)) {
      add(
        issues,
        path + "[" + index + "]",
        "EDIT_ARRAY_VALUE_DUPLICATE",
        "集合不能包含重复值",
      );
    }
    seen.add(normalized);
  });
}

function fieldArray(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input)) {
    add(issues, path, "EDIT_FIELD_ARRAY_REQUIRED", "字段集合必须是数组");
    return;
  }
  input.forEach((value, index) =>
    field(value, path + "[" + index + "]", issues),
  );
  if (new Set(input.map(String)).size !== input.length) {
    add(issues, path, "EDIT_ARRAY_VALUE_DUPLICATE", "集合不能包含重复值");
  }
}

function referenceArray<T>(
  input: unknown,
  allowed: Map<string, T>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  idArray(input, path, issues);
  if (!Array.isArray(input)) return;
  input.forEach((value, index) => {
    if (!allowed.has(String(value ?? ""))) {
      add(
        issues,
        path + "[" + index + "]",
        "EDIT_DEPENDENCY_REFERENCE_UNKNOWN",
        "依赖引用不存在",
      );
    }
  });
}

function reference<T>(
  value: unknown,
  allowed: Map<string, T>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  safeId(value, path, issues);
  if (!allowed.has(String(value ?? ""))) {
    add(issues, path, "EDIT_DEPENDENCY_REFERENCE_UNKNOWN", "依赖引用不存在");
  }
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

function positiveId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!POSITIVE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "EDIT_POSITIVE_ID_REQUIRED", "必须是正整数标识");
  }
}

function safeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SAFE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "EDIT_SAFE_ID_REQUIRED", "必须是安全标识符");
  }
}

function field(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  const normalized = String(value ?? "").trim();
  if (
    !normalized ||
    normalized.length > 128 ||
    hasControls(normalized, false)
  ) {
    add(issues, path, "EDIT_FIELD_CODE_INVALID", "字段编码无效");
  }
}

function text(
  value: unknown,
  path: string,
  maxBytes: number,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !value.trim()) {
    add(issues, path, "EDIT_TEXT_REQUIRED", "必须是非空文本");
    return;
  }
  if (
    new TextEncoder().encode(value).byteLength > maxBytes ||
    hasControls(value, true)
  ) {
    add(issues, path, "EDIT_TEXT_INVALID", "文本内容或长度无效");
  }
}

function integer(
  value: unknown,
  min: number,
  max: number,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    add(issues, path, "EDIT_INTEGER_OUT_OF_RANGE", "整数超出允许范围");
  }
}

function exact(
  value: unknown,
  expected: unknown,
  path: string,
  code: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value !== expected) add(issues, path, code, "固定合同值无效");
}

function rejectUnknown(
  input: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  Object.keys(input).forEach((key) => {
    if (!allowed.has(key)) {
      add(
        issues,
        path ? path + "." + key : key,
        "UNKNOWN_FIELD",
        "存在未声明字段",
      );
    }
  });
}

function add(
  issues: AiHtmlContractIssue[],
  path: string,
  code: string,
  message: string,
): void {
  issues.push({ path, code, message });
}

function sameArray(left: string[], right: string[]): boolean {
  return (
    Array.isArray(left) &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function hasControls(value: string, allowWhitespace: boolean): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      allowWhitespace &&
      (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d)
    ) {
      return false;
    }
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

function invalid<T>(code: string, message: string): AiHtmlValidationResult<T> {
  return { ok: false, issues: [{ path: "", code, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
