import {
  AI_HTML_SECURE_ASSET_SCHEMA_VERSION,
  AI_HTML_SECURE_MAX_TRUSTED_RUNTIME_BYTES,
  AI_HTML_SECURITY_POLICY_VERSION,
  AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
  aiHtmlSecureAssetBundleFingerprintInput,
  defaultAiHtmlCspResourceManifest,
  stableFingerprint,
  validateAiHtmlGenerationCandidateBundle,
  validateAiHtmlSecureAssetBundle,
  type AiHtmlArtifactManifest,
  type AiHtmlContractIssue,
  type AiHtmlInteractionPlan,
  type AiHtmlSecureAssetBundle,
} from '@sanqingqi/schemas';
import {
  html as parse5Html,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
  type ParserError,
} from 'parse5';
import {
  parse as parseCss,
  type AtRule,
  type ChildNode as CssChildNode,
  type Declaration,
  type Rule,
} from 'postcss';
import valueParser from 'postcss-value-parser';

const HTML_MAX_ELEMENTS = 5_000;
const HTML_MAX_ATTRIBUTES = 20_000;
const HTML_MAX_ATTRIBUTES_PER_ELEMENT = 64;
const HTML_MAX_DEPTH = 64;
const HTML_MAX_COMMENTS = 2_000;
const HTML_MAX_INLINE_STYLE_BYTES = 32 * 1024;
const SVG_MAX_ELEMENTS = 2_000;
const MANIFEST_MAX_BLOCKS = 256;
const MANIFEST_MAX_QUERY_BINDINGS = 128;
const MANIFEST_MAX_BLOCK_QUERY_REFERENCES = 2_048;
const CSS_MAX_NODES = 20_000;
const CSS_MAX_RULES = 5_000;
const CSS_MAX_DECLARATIONS = 12_000;
const CSS_MAX_AT_RULES = 1_024;
const CSS_MAX_DEPTH = 16;
const CSS_MAX_SELECTOR_BYTES = 4_096;
const CSS_MAX_TOTAL_SELECTOR_BYTES = 256 * 1024;
const CSS_MAX_VALUE_BYTES = 64 * 1024;
const CSS_MAX_EMBEDDED_RESOURCE_BYTES = 512 * 1024;

const HTML_NAMESPACE = parse5Html.NS.HTML;
const SVG_NAMESPACE = parse5Html.NS.SVG;
const MATHML_NAMESPACE = parse5Html.NS.MATHML;
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const SAFE_FRAGMENT_PATTERN = /^#[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const DOCUMENT_STRUCTURE_PATTERN =
  /<!doctype\b|<\/?(?:html|head|body)(?:\s|\/?>)/iu;
const HTML_FORBIDDEN_TAGS = new Set([
  'applet',
  'base',
  'embed',
  'frame',
  'frameset',
  'form',
  'iframe',
  'link',
  'meta',
  'noembed',
  'noframes',
  'noscript',
  'object',
  'plaintext',
  'script',
  'style',
  'template',
  'xmp',
]);
const SVG_FORBIDDEN_TAGS = new Set([
  'animate',
  'animatemotion',
  'animatetransform',
  'discard',
  'foreignobject',
  'script',
  'set',
  'style',
]);
const URL_ATTRIBUTES = new Set([
  'action',
  'background',
  'cite',
  'data',
  'formaction',
  'href',
  'longdesc',
  'manifest',
  'ping',
  'poster',
  'profile',
  'src',
  'srcdoc',
  'srcset',
  'xlink:href',
]);
const FORBIDDEN_ATTRIBUTES = new Set([
  'accesskey',
  'autofocus',
  'crossorigin',
  'download',
  'form',
  'formenctype',
  'formmethod',
  'formnovalidate',
  'formtarget',
  'http-equiv',
  'integrity',
  'is',
  'name',
  'nonce',
  'referrerpolicy',
  'target',
  'xml:base',
]);
const SVG_CSS_VALUE_ATTRIBUTES = new Set([
  'clip-path',
  'color-profile',
  'cursor',
  'fill',
  'filter',
  'marker',
  'marker-end',
  'marker-mid',
  'marker-start',
  'mask',
  'stroke',
]);
const RESERVED_DOM_IDS = new Set([
  'sanqingqibi',
  '__proto__',
  'constructor',
  'prototype',
]);
const ALLOWED_AT_RULES = new Set([
  'container',
  'font-face',
  'keyframes',
  '-webkit-keyframes',
  'layer',
  'media',
  'page',
  'supports',
]);
const FORBIDDEN_CSS_PROPERTIES = new Set(['behavior', '-moz-binding']);
const FORBIDDEN_CSS_FUNCTIONS = new Set([
  'cross-fade',
  'element',
  'expression',
  'image',
  'image-set',
  '-webkit-image-set',
  'local',
  'paint',
]);
const RESOURCE_PROTOCOL_PATTERN =
  /(?:^|[^a-z0-9+.-])(?:https?|ftp|file|javascript|vbscript):|(?:^|[\s('"=])\/\//iu;
const SAFE_DATA_IMAGE_PATTERN =
  /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/iu;
const SAFE_DATA_FONT_PATTERN =
  /^data:(?:font\/(?:woff2?|opentype|truetype)|application\/(?:font-woff|vnd\.ms-fontobject));base64,[a-z0-9+/=\s]+$/iu;

export type AiHtmlAssetValidationSummary = {
  securityPolicyVersion: typeof AI_HTML_SECURITY_POLICY_VERSION;
  compilerVersion: typeof AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION;
  html: {
    elements: number;
    attributes: number;
    comments: number;
    maxDepth: number;
    svgElements: number;
    blocks: number;
  };
  css: {
    nodes: number;
    rules: number;
    declarations: number;
    atRules: number;
    maxDepth: number;
    embeddedResources: number;
  };
  interactionActions: number;
};

export type AiHtmlSecurityCompilationResult = {
  bundle: AiHtmlSecureAssetBundle;
  validationSummary: AiHtmlAssetValidationSummary;
};

export class AiHtmlSecurityValidationError extends Error {
  readonly name = 'AiHtmlSecurityValidationError';
  readonly code = 'AI_HTML_ASSET_SECURITY_REJECTED';

  constructor(readonly issues: AiHtmlContractIssue[]) {
    super('AI_HTML_ASSET_SECURITY_REJECTED');
  }
}

type HtmlValidationResult = {
  html: string;
  stats: AiHtmlAssetValidationSummary['html'];
};

type CssValidationResult = {
  styles: string;
  stats: AiHtmlAssetValidationSummary['css'];
};

export function compileSecureAiHtmlAsset(
  candidateInput: unknown,
  expectedCandidateFingerprint: string,
): AiHtmlSecurityCompilationResult {
  const candidateValidation =
    validateAiHtmlGenerationCandidateBundle(candidateInput);
  if (!candidateValidation.ok) {
    throw new AiHtmlSecurityValidationError(candidateValidation.issues);
  }
  const candidate = candidateValidation.value;
  const candidateFingerprint = stableFingerprint(candidate);
  if (candidateFingerprint !== expectedCandidateFingerprint) {
    throw new AiHtmlSecurityValidationError([
      issue(
        'candidate',
        'CANDIDATE_FINGERPRINT_MISMATCH',
        '候选内容指纹与生成任务不一致',
      ),
    ]);
  }
  if (candidate.manifest.libraries.length !== 0) {
    throw new AiHtmlSecurityValidationError([
      issue(
        'manifest.libraries',
        'HTML_LIBRARY_NOT_APPROVED',
        '当前版本未开放任何第三方运行库',
      ),
    ]);
  }
  validateManifestComplexity(candidate.manifest);

  const html = validateHtml(candidate.html, candidate.manifest);
  const css = validateStylesheet(candidate.styles, 'styles');
  const manifest = compileManifest(candidate.manifest);
  const interactionPlan = structuredClone(candidate.interactionPlan);
  const trustedRuntime = compileTrustedRuntime(interactionPlan, manifest);
  if (
    Buffer.byteLength(trustedRuntime, 'utf8') >
    AI_HTML_SECURE_MAX_TRUSTED_RUNTIME_BYTES
  ) {
    throw new AiHtmlSecurityValidationError([
      issue(
        'trustedRuntime',
        'TRUSTED_RUNTIME_TOO_LARGE',
        '平台编译运行时超过大小上限',
      ),
    ]);
  }
  const csp = defaultAiHtmlCspResourceManifest();
  const bundle = {
    schemaVersion: AI_HTML_SECURE_ASSET_SCHEMA_VERSION,
    securityPolicyVersion: AI_HTML_SECURITY_POLICY_VERSION,
    compilerVersion: AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
    html: html.html,
    styles: css.styles,
    interactionPlan,
    trustedRuntime,
    manifest,
    csp,
    fingerprints: {
      candidate: candidateFingerprint,
      html: stableFingerprint(html.html),
      styles: stableFingerprint(css.styles),
      interactionPlan: stableFingerprint(interactionPlan),
      trustedRuntime: stableFingerprint(trustedRuntime),
      manifest: stableFingerprint(manifest),
      csp: stableFingerprint(csp),
      bundle: '',
    },
  } satisfies AiHtmlSecureAssetBundle;
  bundle.fingerprints.bundle = stableFingerprint(
    aiHtmlSecureAssetBundleFingerprintInput(bundle),
  );

  const secureValidation = validateAiHtmlSecureAssetBundle(bundle);
  if (!secureValidation.ok) {
    throw new AiHtmlSecurityValidationError(secureValidation.issues);
  }
  return {
    bundle: secureValidation.value,
    validationSummary: {
      securityPolicyVersion: AI_HTML_SECURITY_POLICY_VERSION,
      compilerVersion: AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
      html: html.stats,
      css: css.stats,
      interactionActions: interactionPlan.actions.length,
    },
  };
}

function validateManifestComplexity(manifest: AiHtmlArtifactManifest): void {
  const issues: AiHtmlContractIssue[] = [];
  if (manifest.blocks.length > MANIFEST_MAX_BLOCKS) {
    issues.push(
      issue(
        'manifest.blocks',
        'MANIFEST_BLOCK_LIMIT_EXCEEDED',
        `正式资产区块不能超过 ${MANIFEST_MAX_BLOCKS} 个`,
      ),
    );
  }
  if (manifest.queryBindings.length > MANIFEST_MAX_QUERY_BINDINGS) {
    issues.push(
      issue(
        'manifest.queryBindings',
        'MANIFEST_QUERY_LIMIT_EXCEEDED',
        `正式资产查询绑定不能超过 ${MANIFEST_MAX_QUERY_BINDINGS} 个`,
      ),
    );
  }
  const queryReferences = manifest.blocks.reduce(
    (total, block) => total + block.queryIds.length,
    0,
  );
  if (queryReferences > MANIFEST_MAX_BLOCK_QUERY_REFERENCES) {
    issues.push(
      issue(
        'manifest.blocks',
        'MANIFEST_QUERY_REFERENCE_LIMIT_EXCEEDED',
        `区块查询引用不能超过 ${MANIFEST_MAX_BLOCK_QUERY_REFERENCES} 条`,
      ),
    );
  }
  if (issues.length) throw new AiHtmlSecurityValidationError(issues);
}

function validateHtml(
  html: string,
  manifest: AiHtmlArtifactManifest,
): HtmlValidationResult {
  const issues: AiHtmlContractIssue[] = [];
  if (DOCUMENT_STRUCTURE_PATTERN.test(html)) {
    issues.push(
      issue(
        'html',
        'HTML_DOCUMENT_STRUCTURE_FORBIDDEN',
        'HTML 入口必须是 body 片段，不能声明文档结构',
      ),
    );
  }
  const parseErrors: ParserError[] = [];
  const fragment = parseFragment(html, {
    sourceCodeLocationInfo: true,
    onParseError: (error) => parseErrors.push(error),
  });
  parseErrors.forEach((error) =>
    issues.push(
      issue(
        htmlPath(error.startLine, error.startCol),
        'HTML_PARSE_ERROR',
        `HTML 语法错误：${error.code}`,
      ),
    ),
  );

  const blockCounts = new Map<string, number>();
  const manifestBlockIds = new Set(
    manifest.blocks.map((block) => block.blockId),
  );
  const manifestQueryIds = new Set(
    manifest.queryBindings.map((binding) => binding.queryId),
  );
  const htmlIds = new Set<string>();
  const stats = {
    elements: 0,
    attributes: 0,
    comments: 0,
    maxDepth: 0,
    svgElements: 0,
    blocks: manifest.blocks.length,
  };

  walkHtml(fragment.childNodes, (node, depth) => {
    stats.maxDepth = Math.max(stats.maxDepth, depth);
    if (node.nodeName === '#comment') {
      stats.comments += 1;
      return;
    }
    if (!isHtmlElement(node)) return;
    stats.elements += 1;
    stats.attributes += node.attrs.length;
    if (node.namespaceURI === SVG_NAMESPACE) stats.svgElements += 1;
    const path = htmlNodePath(node);
    const tagName = node.tagName.toLowerCase();

    if (node.namespaceURI === MATHML_NAMESPACE) {
      issues.push(
        issue(path, 'HTML_MATHML_FORBIDDEN', 'MathML 元素不在允许范围内'),
      );
    } else if (
      node.namespaceURI === HTML_NAMESPACE &&
      HTML_FORBIDDEN_TAGS.has(tagName)
    ) {
      issues.push(
        issue(path, 'HTML_TAG_FORBIDDEN', `禁止使用 <${tagName}> 元素`),
      );
    } else if (
      node.namespaceURI === SVG_NAMESPACE &&
      SVG_FORBIDDEN_TAGS.has(tagName)
    ) {
      issues.push(
        issue(path, 'SVG_TAG_FORBIDDEN', `禁止使用 SVG <${tagName}> 元素`),
      );
    } else if (
      node.namespaceURI !== HTML_NAMESPACE &&
      node.namespaceURI !== SVG_NAMESPACE
    ) {
      issues.push(
        issue(path, 'HTML_NAMESPACE_FORBIDDEN', '元素命名空间不受支持'),
      );
    }

    if (node.attrs.length > HTML_MAX_ATTRIBUTES_PER_ELEMENT) {
      issues.push(
        issue(
          path,
          'HTML_ELEMENT_ATTRIBUTE_LIMIT_EXCEEDED',
          `单个元素属性不能超过 ${HTML_MAX_ATTRIBUTES_PER_ELEMENT} 个`,
        ),
      );
    }

    node.attrs.forEach((attribute) => {
      const qualifiedName = attribute.prefix
        ? `${attribute.prefix}:${attribute.name}`.toLowerCase()
        : attribute.name.toLowerCase();
      const localAttributeName =
        qualifiedName.split(':').at(-1) ?? qualifiedName;
      const attributePath = `${path}@${qualifiedName}`;
      const value = attribute.value.trim();
      if (
        qualifiedName.startsWith('on') ||
        localAttributeName.startsWith('on')
      ) {
        issues.push(
          issue(
            attributePath,
            'HTML_EVENT_ATTRIBUTE_FORBIDDEN',
            'HTML 事件属性不能进入正式资产',
          ),
        );
        return;
      }
      if (FORBIDDEN_ATTRIBUTES.has(qualifiedName)) {
        issues.push(
          issue(
            attributePath,
            'HTML_ATTRIBUTE_FORBIDDEN',
            `属性 ${qualifiedName} 不在允许范围内`,
          ),
        );
        return;
      }
      if (URL_ATTRIBUTES.has(qualifiedName)) {
        if (!isSafeHtmlResource(qualifiedName, value)) {
          issues.push(
            issue(
              attributePath,
              'HTML_RESOURCE_URL_FORBIDDEN',
              '仅允许同页片段或受限 data 资源',
            ),
          );
        }
        return;
      }
      if (qualifiedName === 'style') {
        issues.push(...validateInlineStyle(value, attributePath));
        return;
      }
      if (
        node.namespaceURI === SVG_NAMESPACE &&
        SVG_CSS_VALUE_ATTRIBUTES.has(qualifiedName)
      ) {
        inspectCssValue(value, attributePath, issues, false, {
          embeddedResources: 0,
        });
      }
      if (qualifiedName === 'id') {
        if (!SAFE_ID_PATTERN.test(value)) {
          issues.push(
            issue(
              attributePath,
              'HTML_ID_INVALID',
              'id 必须是安全且稳定的标识符',
            ),
          );
        } else if (RESERVED_DOM_IDS.has(value.toLowerCase())) {
          issues.push(
            issue(
              attributePath,
              'HTML_ID_RESERVED',
              'id 与平台运行时保留名称冲突',
            ),
          );
        } else if (htmlIds.has(value)) {
          issues.push(
            issue(attributePath, 'HTML_ID_DUPLICATE', `id ${value} 重复`),
          );
        } else {
          htmlIds.add(value);
        }
      }
      if (qualifiedName === 'data-ai-block-id') {
        blockCounts.set(value, (blockCounts.get(value) ?? 0) + 1);
        if (!manifestBlockIds.has(value)) {
          issues.push(
            issue(
              attributePath,
              'HTML_BLOCK_NOT_IN_MANIFEST',
              `区块 ${value} 未在 manifest 中声明`,
            ),
          );
        }
      }
      if (
        qualifiedName === 'data-ai-query-id' &&
        !manifestQueryIds.has(value)
      ) {
        issues.push(
          issue(
            attributePath,
            'HTML_QUERY_NOT_IN_MANIFEST',
            `查询绑定 ${value} 未在 manifest 中声明`,
          ),
        );
      }
    });
  });

  enforceHtmlBudget(stats, issues);
  manifest.blocks.forEach((block, index) => {
    const count = blockCounts.get(block.blockId) ?? 0;
    if (count !== 1) {
      issues.push(
        issue(
          `manifest.blocks[${index}].blockId`,
          count === 0 ? 'HTML_BLOCK_MISSING' : 'HTML_BLOCK_DUPLICATE',
          `区块 ${block.blockId} 在 HTML 中必须且只能出现一次`,
        ),
      );
    }
  });
  if (issues.length) throw new AiHtmlSecurityValidationError(issues);
  return { html: serialize(fragment), stats };
}

function enforceHtmlBudget(
  stats: AiHtmlAssetValidationSummary['html'],
  issues: AiHtmlContractIssue[],
): void {
  const checks: Array<[number, number, string, string]> = [
    [stats.elements, HTML_MAX_ELEMENTS, 'HTML_ELEMENT_LIMIT_EXCEEDED', '元素'],
    [
      stats.attributes,
      HTML_MAX_ATTRIBUTES,
      'HTML_ATTRIBUTE_LIMIT_EXCEEDED',
      '属性',
    ],
    [stats.comments, HTML_MAX_COMMENTS, 'HTML_COMMENT_LIMIT_EXCEEDED', '注释'],
    [stats.maxDepth, HTML_MAX_DEPTH, 'HTML_DEPTH_LIMIT_EXCEEDED', '嵌套深度'],
    [
      stats.svgElements,
      SVG_MAX_ELEMENTS,
      'SVG_ELEMENT_LIMIT_EXCEEDED',
      'SVG 元素',
    ],
  ];
  checks.forEach(([actual, limit, code, label]) => {
    if (actual > limit) {
      issues.push(
        issue('html', code, `${label}数量或深度 ${actual} 超过上限 ${limit}`),
      );
    }
  });
}

function walkHtml(
  nodes: DefaultTreeAdapterTypes.ChildNode[],
  visit: (node: DefaultTreeAdapterTypes.ChildNode, depth: number) => void,
): void {
  const stack = nodes
    .slice()
    .reverse()
    .map((node) => ({ node, depth: 1 }));
  while (stack.length) {
    const current = stack.pop()!;
    visit(current.node, current.depth);
    const children: DefaultTreeAdapterTypes.ChildNode[] = [];
    if ('childNodes' in current.node) {
      children.push(...current.node.childNodes);
    }
    if ('content' in current.node) {
      children.push(...current.node.content.childNodes);
    }
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: children[index], depth: current.depth + 1 });
    }
  }
}

function isHtmlElement(
  node: DefaultTreeAdapterTypes.ChildNode,
): node is DefaultTreeAdapterTypes.Element {
  return 'tagName' in node;
}

function htmlNodePath(node: DefaultTreeAdapterTypes.Element): string {
  const location = node.sourceCodeLocation;
  return location
    ? htmlPath(location.startLine, location.startCol)
    : `html<${node.tagName}>`;
}

function htmlPath(line: number, column: number): string {
  return `html:${line}:${column}`;
}

function isSafeHtmlResource(name: string, value: string): boolean {
  if (!value || name === 'srcset' || name === 'srcdoc') return false;
  if (name === 'href' || name === 'xlink:href') {
    return SAFE_FRAGMENT_PATTERN.test(value);
  }
  if (name !== 'src' && name !== 'poster') return false;
  return isSafeEmbeddedResource(value, false);
}

function validateInlineStyle(
  value: string,
  path: string,
): AiHtmlContractIssue[] {
  const issues: AiHtmlContractIssue[] = [];
  if (Buffer.byteLength(value, 'utf8') > HTML_MAX_INLINE_STYLE_BYTES) {
    return [
      issue(
        path,
        'HTML_INLINE_STYLE_TOO_LARGE',
        `内联样式不能超过 ${HTML_MAX_INLINE_STYLE_BYTES} 字节`,
      ),
    ];
  }
  let root: ReturnType<typeof parseCss>;
  try {
    root = parseCss(`sanqingqi-inline {${value}}`, { from: undefined });
  } catch {
    return [issue(path, 'CSS_PARSE_ERROR', '内联样式语法无效')];
  }
  if (
    root.nodes.length !== 1 ||
    root.nodes[0].type !== 'rule' ||
    root.nodes[0].selector !== 'sanqingqi-inline'
  ) {
    return [issue(path, 'CSS_INLINE_STRUCTURE_INVALID', '内联样式结构无效')];
  }
  root.nodes[0].nodes.forEach((node, index) => {
    if (node.type === 'comment') return;
    if (node.type !== 'decl') {
      issues.push(
        issue(
          `${path}[${index}]`,
          'CSS_INLINE_NODE_FORBIDDEN',
          '内联样式只能包含声明',
        ),
      );
      return;
    }
    inspectCssDeclaration(node, `${path}[${index}]`, issues, {
      embeddedResources: 0,
    });
  });
  return issues;
}

function validateStylesheet(styles: string, path: string): CssValidationResult {
  const issues: AiHtmlContractIssue[] = [];
  let root: ReturnType<typeof parseCss>;
  try {
    root = parseCss(styles, { from: undefined });
  } catch {
    throw new AiHtmlSecurityValidationError([
      issue(path, 'CSS_PARSE_ERROR', 'CSS 语法无效'),
    ]);
  }
  const stats = {
    nodes: 0,
    rules: 0,
    declarations: 0,
    atRules: 0,
    maxDepth: 0,
    embeddedResources: 0,
  };
  let totalSelectorBytes = 0;
  root.walk((node) => {
    stats.nodes += 1;
    const depth = cssNodeDepth(node);
    stats.maxDepth = Math.max(stats.maxDepth, depth);
    const nodePath = cssNodePath(path, node);
    if (node.type === 'rule') {
      stats.rules += 1;
      const selectorBytes = Buffer.byteLength(node.selector, 'utf8');
      totalSelectorBytes += selectorBytes;
      if (selectorBytes > CSS_MAX_SELECTOR_BYTES) {
        issues.push(
          issue(
            nodePath,
            'CSS_SELECTOR_TOO_LARGE',
            `单条选择器不能超过 ${CSS_MAX_SELECTOR_BYTES} 字节`,
          ),
        );
      }
      inspectSelector(node, nodePath, issues);
    } else if (node.type === 'decl') {
      stats.declarations += 1;
      inspectCssDeclaration(node, nodePath, issues, stats);
    } else if (node.type === 'atrule') {
      stats.atRules += 1;
      inspectAtRule(node, nodePath, issues, stats);
    }
  });
  if (totalSelectorBytes > CSS_MAX_TOTAL_SELECTOR_BYTES) {
    issues.push(
      issue(
        path,
        'CSS_TOTAL_SELECTOR_LIMIT_EXCEEDED',
        `选择器总量不能超过 ${CSS_MAX_TOTAL_SELECTOR_BYTES} 字节`,
      ),
    );
  }
  const budgetChecks: Array<[number, number, string, string]> = [
    [stats.nodes, CSS_MAX_NODES, 'CSS_NODE_LIMIT_EXCEEDED', 'CSS 节点'],
    [stats.rules, CSS_MAX_RULES, 'CSS_RULE_LIMIT_EXCEEDED', 'CSS 规则'],
    [
      stats.declarations,
      CSS_MAX_DECLARATIONS,
      'CSS_DECLARATION_LIMIT_EXCEEDED',
      'CSS 声明',
    ],
    [
      stats.atRules,
      CSS_MAX_AT_RULES,
      'CSS_AT_RULE_LIMIT_EXCEEDED',
      'CSS at-rule',
    ],
    [stats.maxDepth, CSS_MAX_DEPTH, 'CSS_DEPTH_LIMIT_EXCEEDED', 'CSS 嵌套深度'],
  ];
  budgetChecks.forEach(([actual, limit, code, label]) => {
    if (actual > limit) {
      issues.push(issue(path, code, `${label} ${actual} 超过上限 ${limit}`));
    }
  });
  if (issues.length) throw new AiHtmlSecurityValidationError(issues);
  return { styles, stats };
}

function inspectSelector(
  rule: Rule,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  const normalized = decodeCssEscapes(rule.selector).toLowerCase();
  if (normalized.includes('javascript:') || normalized.includes('vbscript:')) {
    issues.push(
      issue(path, 'CSS_SELECTOR_FORBIDDEN', '选择器包含危险协议标记'),
    );
  }
}

function inspectAtRule(
  atRule: AtRule,
  path: string,
  issues: AiHtmlContractIssue[],
  stats: { embeddedResources: number },
): void {
  const name = decodeCssEscapes(atRule.name).toLowerCase();
  if (!ALLOWED_AT_RULES.has(name)) {
    issues.push(
      issue(path, 'CSS_AT_RULE_FORBIDDEN', `不允许使用 @${name || 'unknown'}`),
    );
    return;
  }
  inspectCssValue(atRule.params, `${path}.params`, issues, false, stats);
}

function inspectCssDeclaration(
  declaration: Declaration,
  path: string,
  issues: AiHtmlContractIssue[],
  stats: { embeddedResources: number },
): void {
  const property = decodeCssEscapes(declaration.prop).toLowerCase();
  if (!/^(?:--[a-z0-9_-]{1,128}|-?[a-z][a-z0-9-]{0,127})$/u.test(property)) {
    issues.push(issue(path, 'CSS_PROPERTY_INVALID', 'CSS 属性名格式无效'));
    return;
  }
  if (FORBIDDEN_CSS_PROPERTIES.has(property)) {
    issues.push(
      issue(path, 'CSS_PROPERTY_FORBIDDEN', `禁止使用 ${property} 属性`),
    );
  }
  if (Buffer.byteLength(declaration.value, 'utf8') > CSS_MAX_VALUE_BYTES) {
    issues.push(
      issue(
        path,
        'CSS_VALUE_TOO_LARGE',
        `单条 CSS 值不能超过 ${CSS_MAX_VALUE_BYTES} 字节`,
      ),
    );
  }
  const parent = declaration.parent;
  const allowFontData =
    property === 'src' &&
    parent?.type === 'atrule' &&
    decodeCssEscapes(parent.name).toLowerCase() === 'font-face';
  inspectCssValue(declaration.value, path, issues, allowFontData, stats);
}

function inspectCssValue(
  value: string,
  path: string,
  issues: AiHtmlContractIssue[],
  allowFontData: boolean,
  stats: { embeddedResources: number },
): void {
  const normalized = decodeCssEscapes(value).toLowerCase();
  if (
    normalized.includes('@import') ||
    normalized.includes('javascript:') ||
    normalized.includes('vbscript:') ||
    RESOURCE_PROTOCOL_PATTERN.test(normalized)
  ) {
    issues.push(
      issue(path, 'CSS_RESOURCE_URL_FORBIDDEN', 'CSS 包含外部或危险资源协议'),
    );
  }
  let parsed: ReturnType<typeof valueParser>;
  try {
    parsed = valueParser(value);
  } catch {
    issues.push(issue(path, 'CSS_VALUE_PARSE_ERROR', 'CSS 值语法无效'));
    return;
  }
  parsed.walk((node) => {
    if ('unclosed' in node && node.unclosed) {
      issues.push(issue(path, 'CSS_VALUE_UNCLOSED', 'CSS 值存在未闭合结构'));
    }
    if (node.type !== 'function') return;
    const functionName = decodeCssEscapes(node.value).toLowerCase();
    if (FORBIDDEN_CSS_FUNCTIONS.has(functionName)) {
      issues.push(
        issue(path, 'CSS_FUNCTION_FORBIDDEN', `禁止使用 ${functionName}()`),
      );
      return false;
    }
    if (functionName !== 'url') return;
    const rawUrl = valueParser.stringify(node.nodes).trim();
    const url = stripCssQuotes(decodeCssEscapes(rawUrl).trim());
    if (!isSafeCssResource(url, allowFontData)) {
      issues.push(
        issue(
          path,
          'CSS_RESOURCE_URL_FORBIDDEN',
          'CSS url() 仅允许同页片段或受限 data 资源',
        ),
      );
    } else if (url.toLowerCase().startsWith('data:')) {
      stats.embeddedResources += 1;
    }
    return false;
  });
}

function isSafeCssResource(value: string, allowFontData: boolean): boolean {
  if (SAFE_FRAGMENT_PATTERN.test(value)) return true;
  return isSafeEmbeddedResource(value, allowFontData);
}

function isSafeEmbeddedResource(
  value: string,
  allowFontData: boolean,
): boolean {
  if (Buffer.byteLength(value, 'utf8') > CSS_MAX_EMBEDDED_RESOURCE_BYTES) {
    return false;
  }
  if (SAFE_DATA_IMAGE_PATTERN.test(value)) return true;
  return allowFontData && SAFE_DATA_FONT_PATTERN.test(value);
}

function stripCssQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1).trim();
  }
  return value;
}

function decodeCssEscapes(value: string): string {
  return value.replace(
    /\\(?:([0-9a-f]{1,6})(?:\r\n|[\n\r\f\t ])?|([^\n\r\f0-9a-f]))/giu,
    (_match, hex: string | undefined, escaped: string | undefined) => {
      if (hex) {
        const codePoint = Number.parseInt(hex, 16);
        return codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : '\uFFFD';
      }
      return escaped ?? '';
    },
  );
}

function cssNodeDepth(node: CssChildNode): number {
  let depth = 0;
  let current: CssChildNode | undefined = node;
  while (current.parent) {
    depth += 1;
    if (depth > CSS_MAX_DEPTH) return depth;
    current = current.parent as CssChildNode;
  }
  return depth;
}

function cssNodePath(prefix: string, node: CssChildNode): string {
  const start = node.source?.start;
  return start ? `${prefix}:${start.line}:${start.column}` : prefix;
}

function compileManifest(
  candidateManifest: AiHtmlArtifactManifest,
): AiHtmlArtifactManifest {
  const manifest = structuredClone(candidateManifest);
  manifest.runtime = {
    mode: 'platform_compiled',
    compilerVersion: AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
  };
  manifest.libraries = [];
  return manifest;
}

export function compileTrustedRuntime(
  interactionPlan: AiHtmlInteractionPlan,
  manifest: AiHtmlArtifactManifest,
): string {
  const blockQueries = Object.fromEntries(
    manifest.blocks.map((block) => [block.blockId, [...block.queryIds]]),
  );
  const queryTargets = Object.fromEntries(
    manifest.queryBindings.map((binding) => [
      binding.queryId,
      manifest.blocks
        .filter((block) => block.queryIds.includes(binding.queryId))
        .map((block) => block.blockId),
    ]),
  );
  const config = serializeForTrustedRuntime({
    actions: interactionPlan.actions,
    blockQueries,
    queryTargets,
    refreshPolicy: manifest.refreshPolicy,
  });
  return `(() => {
  'use strict';
  const config = ${config};
  const blockSelector = (blockId) => '[data-ai-block-id="' + blockId + '"]';
  const findBlock = (blockId) => document.querySelector(blockSelector(blockId));
  const eventValue = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return null;
    if (target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio')) return target.checked ? target.value : null;
    return target.value;
  };
  const dispatch = (blockId, type, detail) => {
    const block = findBlock(blockId);
    if (block) block.dispatchEvent(new CustomEvent(type, { detail }));
  };
  const runQuery = async (runtime, queryId, payload, targetBlockIds) => {
    try {
      const result = await runtime.query(queryId, payload);
      targetBlockIds.forEach((blockId) => dispatch(blockId, 'sanqingqi:query-result', { queryId, result }));
    } catch (error) {
      runtime.reportError(error, { kind: 'declarative-query', queryId });
      targetBlockIds.forEach((blockId) => dispatch(blockId, 'sanqingqi:query-error', { queryId }));
    }
  };
  const execute = (runtime, action, event) => {
    if (action.operation === 'focus_block') {
      action.targetBlockIds.forEach((blockId) => findBlock(blockId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      return;
    }
    if (action.operation === 'refresh_query' && action.queryId) {
      void runQuery(runtime, action.queryId, {}, action.targetBlockIds);
      return;
    }
    if (action.operation !== 'set_filter' && action.operation !== 'clear_filter') return;
    const filters = action.operation === 'set_filter'
      ? [{ field: action.field, operator: 'eq', value: eventValue(event) }]
      : [];
    const queryIds = new Set();
    action.targetBlockIds.forEach((blockId) => (config.blockQueries[blockId] || []).forEach((queryId) => queryIds.add(queryId)));
    queryIds.forEach((queryId) => void runQuery(runtime, queryId, { filters }, action.targetBlockIds));
  };
  const refreshAll = (runtime) => {
    Object.keys(config.queryTargets).forEach((queryId) => {
      void runQuery(runtime, queryId, {}, config.queryTargets[queryId]);
    });
  };
  const bind = () => {
    const runtime = window.SanqingqiBI;
    if (!runtime || typeof runtime.query !== 'function' || typeof runtime.reportError !== 'function') return;
    config.actions.forEach((action) => {
      const source = findBlock(action.sourceBlockId);
      if (!source) {
        runtime.reportError('Declarative interaction source block is missing', { kind: 'declarative-bind', actionId: action.actionId });
        return;
      }
      source.addEventListener(action.trigger, (event) => {
        if (action.trigger === 'submit') event.preventDefault();
        execute(runtime, action, event);
      });
    });
    if (config.refreshPolicy.mode === 'on_open' || config.refreshPolicy.mode === 'interval') refreshAll(runtime);
    if (config.refreshPolicy.mode === 'interval') {
      window.setInterval(() => refreshAll(runtime), config.refreshPolicy.intervalSeconds * 1000);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();`;
}

function serializeForTrustedRuntime(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, (character) => {
    switch (character) {
      case '<':
        return '\\u003c';
      case '>':
        return '\\u003e';
      case '&':
        return '\\u0026';
      case '\u2028':
        return '\\u2028';
      default:
        return '\\u2029';
    }
  });
}

function issue(
  path: string,
  code: string,
  message: string,
): AiHtmlContractIssue {
  return { path, code, message };
}
