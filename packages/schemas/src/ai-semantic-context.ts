export const AI_SEMANTIC_CONTEXT_SCHEMA_VERSION = 1 as const;
export const AI_SEMANTIC_CONTEXT_COMPILER_VERSION =
  "ai-semantic-context.v1" as const;

export type AiSemanticContextDataType =
  | "number"
  | "string"
  | "temporal"
  | "boolean"
  | "json"
  | "binary"
  | "unknown";

export type AiSemanticContextFieldRole = "dimension" | "measure" | "attribute";

export type AiSemanticContextAggregation =
  | "SUM"
  | "AVG"
  | "COUNT"
  | "COUNT_DISTINCT"
  | "MAX"
  | "MIN";

export type AiSemanticContextField = {
  code: string;
  name: string;
  description: string | null;
  dataType: AiSemanticContextDataType;
  role: AiSemanticContextFieldRole;
  nullable: boolean;
  defaultAggregation: AiSemanticContextAggregation | null;
  displayFormat: string | null;
};

export type AiSemanticContextEntity = {
  code: string;
  name: string;
  description: string | null;
  fields: AiSemanticContextField[];
};

export type AiSemanticContextRelationship = {
  code: string;
  name: string;
  description: string | null;
  leftEntity: string;
  rightEntity: string;
  joinType: "inner" | "left" | "right" | "full";
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
};

export type AiSemanticContextMetric = {
  code: string;
  name: string;
  description: string | null;
  displayFormat: string | null;
  authoritative: boolean;
  dependsOnMetrics: string[];
};

export type AiSemanticContextV1 = {
  schemaVersion: typeof AI_SEMANTIC_CONTEXT_SCHEMA_VERSION;
  compilerVersion: typeof AI_SEMANTIC_CONTEXT_COMPILER_VERSION;
  model: {
    code: string;
    name: string;
    description: string | null;
    versionNo: number;
    sourceFingerprint: string;
  };
  entities: AiSemanticContextEntity[];
  relationships: AiSemanticContextRelationship[];
  metrics: AiSemanticContextMetric[];
  policy: {
    dataAccess: "query_bindings_only";
    rowLevelSecurity: "server_enforced";
    fieldSecurity: "server_enforced";
    containsDataRows: false;
    containsSql: false;
    containsUserContext: false;
    containsConnectionDetails: false;
    containsSecrets: false;
  };
};

export type AiSemanticContextIssue = {
  path: string;
  code: string;
  message: string;
};

export type AiSemanticContextValidationResult =
  | { ok: true; value: AiSemanticContextV1 }
  | { ok: false; issues: AiSemanticContextIssue[] };

const ROOT_KEYS = new Set([
  "schemaVersion",
  "compilerVersion",
  "model",
  "entities",
  "relationships",
  "metrics",
  "policy",
]);
const MODEL_KEYS = new Set([
  "code",
  "name",
  "description",
  "versionNo",
  "sourceFingerprint",
]);
const ENTITY_KEYS = new Set(["code", "name", "description", "fields"]);
const FIELD_KEYS = new Set([
  "code",
  "name",
  "description",
  "dataType",
  "role",
  "nullable",
  "defaultAggregation",
  "displayFormat",
]);
const RELATIONSHIP_KEYS = new Set([
  "code",
  "name",
  "description",
  "leftEntity",
  "rightEntity",
  "joinType",
  "cardinality",
]);
const METRIC_KEYS = new Set([
  "code",
  "name",
  "description",
  "displayFormat",
  "authoritative",
  "dependsOnMetrics",
]);
const POLICY_KEYS = new Set([
  "dataAccess",
  "rowLevelSecurity",
  "fieldSecurity",
  "containsDataRows",
  "containsSql",
  "containsUserContext",
  "containsConnectionDetails",
  "containsSecrets",
]);
const SAFE_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const DATA_TYPES = new Set<AiSemanticContextDataType>([
  "number",
  "string",
  "temporal",
  "boolean",
  "json",
  "binary",
  "unknown",
]);
const FIELD_ROLES = new Set<AiSemanticContextFieldRole>([
  "dimension",
  "measure",
  "attribute",
]);
const AGGREGATIONS = new Set<AiSemanticContextAggregation>([
  "SUM",
  "AVG",
  "COUNT",
  "COUNT_DISTINCT",
  "MAX",
  "MIN",
]);
const JOIN_TYPES = new Set(["inner", "left", "right", "full"]);
const CARDINALITIES = new Set([
  "one_to_one",
  "one_to_many",
  "many_to_one",
  "many_to_many",
]);
const FORBIDDEN_TEXT_PATTERNS = [
  /(?:https?|jdbc|postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|clickhouse|snowflake):\/\//iu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /\b(?:authorization|api[_ -]?key|access[_ -]?token|password|passwd|pwd|secret|cookie)\b\s*(?::|=|为|是)\s*\S+/iu,
  /\bbearer\s+[A-Za-z0-9._~+\/-]{8,}/iu,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u,
  /\bsk-[A-Za-z0-9_-]{12,}\b/u,
  /\bselect\s+[\s\S]{1,240}?\s+from\b/iu,
  /\binsert\s+into\b/iu,
  /\bupdate\s+[A-Za-z0-9_."`\[\]]+\s+set\b/iu,
  /\bdelete\s+from\b/iu,
  /\b(?:drop|alter|create|truncate)\s+(?:table|view|schema|database)\b/iu,
  /\b(?:grant|revoke)\s+[\s\S]{1,120}?\s+on\b/iu,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu,
  /(?<!\d)1[3-9]\d{9}(?!\d)/u,
  /(?<!\d)\d{17}[0-9Xx](?!\d)/u,
  /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/u,
];

export function aiSemanticContextTextIsSafe(value: string): boolean {
  return !FORBIDDEN_TEXT_PATTERNS.some((pattern) => pattern.test(value));
}

export function validateAiSemanticContext(
  input: unknown,
): AiSemanticContextValidationResult {
  const issues: AiSemanticContextIssue[] = [];
  if (!isRecord(input)) {
    return {
      ok: false,
      issues: [
        {
          path: "",
          code: "CONTEXT_OBJECT_REQUIRED",
          message: "AI 语义上下文必须是对象",
        },
      ],
    };
  }
  rejectUnknownKeys(input, ROOT_KEYS, "", issues);
  if (input.schemaVersion !== AI_SEMANTIC_CONTEXT_SCHEMA_VERSION) {
    issue(
      issues,
      "schemaVersion",
      "SCHEMA_VERSION_UNSUPPORTED",
      "上下文版本不受支持",
    );
  }
  if (input.compilerVersion !== AI_SEMANTIC_CONTEXT_COMPILER_VERSION) {
    issue(
      issues,
      "compilerVersion",
      "COMPILER_VERSION_UNSUPPORTED",
      "编译器版本不受支持",
    );
  }

  validateModel(input.model, issues);
  const { entityCodes } = validateEntities(input.entities, issues);
  validateRelationships(input.relationships, entityCodes, issues);
  validateMetrics(input.metrics, issues);
  validatePolicy(input.policy, issues);

  return issues.length
    ? { ok: false, issues }
    : { ok: true, value: input as AiSemanticContextV1 };
}

function validateModel(input: unknown, issues: AiSemanticContextIssue[]): void {
  if (!isRecord(input)) {
    issue(issues, "model", "MODEL_OBJECT_REQUIRED", "模型信息必须是对象");
    return;
  }
  rejectUnknownKeys(input, MODEL_KEYS, "model", issues);
  requiredCode(input.code, "model.code", issues);
  requiredText(input.name, "model.name", 128, issues);
  nullableText(input.description, "model.description", 512, issues);
  if (!Number.isInteger(input.versionNo) || Number(input.versionNo) < 1) {
    issue(
      issues,
      "model.versionNo",
      "VERSION_NUMBER_INVALID",
      "版本号必须是正整数",
    );
  }
  if (
    typeof input.sourceFingerprint !== "string" ||
    !SHA256_PATTERN.test(input.sourceFingerprint)
  ) {
    issue(
      issues,
      "model.sourceFingerprint",
      "SOURCE_FINGERPRINT_INVALID",
      "来源指纹必须是 SHA-256",
    );
  }
}

function validateEntities(
  input: unknown,
  issues: AiSemanticContextIssue[],
): { entityCodes: Set<string>; fieldCodes: Set<string> } {
  const entityCodes = new Set<string>();
  const fieldCodes = new Set<string>();
  if (!Array.isArray(input) || input.length === 0) {
    issue(issues, "entities", "ENTITY_REQUIRED", "至少需要一个可用业务实体");
    return { entityCodes, fieldCodes };
  }
  input.forEach((raw, entityIndex) => {
    const path = `entities[${entityIndex}]`;
    if (!isRecord(raw)) {
      issue(issues, path, "ENTITY_OBJECT_REQUIRED", "业务实体必须是对象");
      return;
    }
    rejectUnknownKeys(raw, ENTITY_KEYS, path, issues);
    requiredCode(raw.code, `${path}.code`, issues);
    requiredText(raw.name, `${path}.name`, 128, issues);
    nullableText(raw.description, `${path}.description`, 512, issues);
    const entityCode = typeof raw.code === "string" ? raw.code : "";
    duplicate(
      entityCodes,
      entityCode,
      `${path}.code`,
      "ENTITY_CODE_DUPLICATE",
      issues,
    );

    if (!Array.isArray(raw.fields) || raw.fields.length === 0) {
      issue(
        issues,
        `${path}.fields`,
        "FIELD_REQUIRED",
        "业务实体至少需要一个安全可见字段",
      );
      return;
    }
    raw.fields.forEach((field, fieldIndex) => {
      const fieldPath = `${path}.fields[${fieldIndex}]`;
      if (!isRecord(field)) {
        issue(issues, fieldPath, "FIELD_OBJECT_REQUIRED", "字段必须是对象");
        return;
      }
      rejectUnknownKeys(field, FIELD_KEYS, fieldPath, issues);
      requiredCode(field.code, `${fieldPath}.code`, issues);
      requiredText(field.name, `${fieldPath}.name`, 128, issues);
      nullableText(field.description, `${fieldPath}.description`, 512, issues);
      const fieldCode = typeof field.code === "string" ? field.code : "";
      duplicate(
        fieldCodes,
        fieldCode,
        `${fieldPath}.code`,
        "FIELD_CODE_DUPLICATE",
        issues,
      );
      if (!DATA_TYPES.has(field.dataType as AiSemanticContextDataType)) {
        issue(
          issues,
          `${fieldPath}.dataType`,
          "FIELD_DATA_TYPE_INVALID",
          "字段数据类型不受支持",
        );
      }
      if (!FIELD_ROLES.has(field.role as AiSemanticContextFieldRole)) {
        issue(
          issues,
          `${fieldPath}.role`,
          "FIELD_ROLE_INVALID",
          "字段语义角色不受支持",
        );
      }
      if (typeof field.nullable !== "boolean") {
        issue(
          issues,
          `${fieldPath}.nullable`,
          "FIELD_NULLABLE_INVALID",
          "nullable 必须是布尔值",
        );
      }
      if (
        field.defaultAggregation !== null &&
        !AGGREGATIONS.has(
          field.defaultAggregation as AiSemanticContextAggregation,
        )
      ) {
        issue(
          issues,
          `${fieldPath}.defaultAggregation`,
          "FIELD_AGGREGATION_INVALID",
          "默认聚合不受支持",
        );
      }
      nullableText(
        field.displayFormat,
        `${fieldPath}.displayFormat`,
        64,
        issues,
      );
    });
  });
  return { entityCodes, fieldCodes };
}

function validateRelationships(
  input: unknown,
  entityCodes: Set<string>,
  issues: AiSemanticContextIssue[],
): void {
  if (!Array.isArray(input)) {
    issue(
      issues,
      "relationships",
      "RELATIONSHIP_ARRAY_REQUIRED",
      "关系必须是数组",
    );
    return;
  }
  const codes = new Set<string>();
  input.forEach((raw, index) => {
    const path = `relationships[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, "RELATIONSHIP_OBJECT_REQUIRED", "关系必须是对象");
      return;
    }
    rejectUnknownKeys(raw, RELATIONSHIP_KEYS, path, issues);
    requiredCode(raw.code, `${path}.code`, issues);
    requiredText(raw.name, `${path}.name`, 128, issues);
    nullableText(raw.description, `${path}.description`, 512, issues);
    const code = typeof raw.code === "string" ? raw.code : "";
    duplicate(
      codes,
      code,
      `${path}.code`,
      "RELATIONSHIP_CODE_DUPLICATE",
      issues,
    );
    for (const key of ["leftEntity", "rightEntity"] as const) {
      requiredCode(raw[key], `${path}.${key}`, issues);
      if (typeof raw[key] === "string" && !entityCodes.has(raw[key])) {
        issue(
          issues,
          `${path}.${key}`,
          "RELATIONSHIP_ENTITY_NOT_FOUND",
          "关系端点不在上下文中",
        );
      }
    }
    if (!JOIN_TYPES.has(String(raw.joinType))) {
      issue(
        issues,
        `${path}.joinType`,
        "RELATIONSHIP_JOIN_TYPE_INVALID",
        "JOIN 类型不受支持",
      );
    }
    if (!CARDINALITIES.has(String(raw.cardinality))) {
      issue(
        issues,
        `${path}.cardinality`,
        "RELATIONSHIP_CARDINALITY_INVALID",
        "关系基数不受支持",
      );
    }
  });
}

function validateMetrics(
  input: unknown,
  issues: AiSemanticContextIssue[],
): void {
  if (!Array.isArray(input)) {
    issue(issues, "metrics", "METRIC_ARRAY_REQUIRED", "指标必须是数组");
    return;
  }
  const codes = new Set<string>();
  input.forEach((raw, index) => {
    const path = `metrics[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, "METRIC_OBJECT_REQUIRED", "指标必须是对象");
      return;
    }
    rejectUnknownKeys(raw, METRIC_KEYS, path, issues);
    requiredCode(raw.code, `${path}.code`, issues);
    requiredText(raw.name, `${path}.name`, 128, issues);
    nullableText(raw.description, `${path}.description`, 512, issues);
    nullableText(raw.displayFormat, `${path}.displayFormat`, 64, issues);
    const code = typeof raw.code === "string" ? raw.code : "";
    duplicate(codes, code, `${path}.code`, "METRIC_CODE_DUPLICATE", issues);
    if (typeof raw.authoritative !== "boolean") {
      issue(
        issues,
        `${path}.authoritative`,
        "METRIC_AUTHORITATIVE_INVALID",
        "authoritative 必须是布尔值",
      );
    }
    if (!Array.isArray(raw.dependsOnMetrics)) {
      issue(
        issues,
        `${path}.dependsOnMetrics`,
        "METRIC_DEPENDENCY_ARRAY_REQUIRED",
        "指标依赖必须是数组",
      );
    } else {
      const dependencyCodes = new Set<string>();
      raw.dependsOnMetrics.forEach((dependency, dependencyIndex) => {
        const dependencyPath = `${path}.dependsOnMetrics[${dependencyIndex}]`;
        requiredCode(dependency, dependencyPath, issues);
        if (typeof dependency === "string") {
          duplicate(
            dependencyCodes,
            dependency,
            dependencyPath,
            "METRIC_DEPENDENCY_DUPLICATE",
            issues,
          );
        }
      });
    }
  });
  input.forEach((raw, index) => {
    if (!isRecord(raw) || !Array.isArray(raw.dependsOnMetrics)) return;
    raw.dependsOnMetrics.forEach((dependency, dependencyIndex) => {
      if (typeof dependency === "string" && !codes.has(dependency)) {
        issue(
          issues,
          `metrics[${index}].dependsOnMetrics[${dependencyIndex}]`,
          "METRIC_DEPENDENCY_NOT_FOUND",
          "指标依赖不在上下文中",
        );
      }
    });
  });
}

function validatePolicy(
  input: unknown,
  issues: AiSemanticContextIssue[],
): void {
  if (!isRecord(input)) {
    issue(issues, "policy", "POLICY_OBJECT_REQUIRED", "安全策略必须是对象");
    return;
  }
  rejectUnknownKeys(input, POLICY_KEYS, "policy", issues);
  const expected: Record<string, unknown> = {
    dataAccess: "query_bindings_only",
    rowLevelSecurity: "server_enforced",
    fieldSecurity: "server_enforced",
    containsDataRows: false,
    containsSql: false,
    containsUserContext: false,
    containsConnectionDetails: false,
    containsSecrets: false,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (input[key] !== value) {
      issue(
        issues,
        `policy.${key}`,
        "POLICY_VALUE_INVALID",
        "安全策略值不符合平台约束",
      );
    }
  }
}

function requiredCode(
  value: unknown,
  path: string,
  issues: AiSemanticContextIssue[],
): void {
  if (typeof value !== "string" || !SAFE_CODE_PATTERN.test(value)) {
    issue(issues, path, "SAFE_CODE_REQUIRED", "必须使用安全业务编码");
  }
}

function requiredText(
  value: unknown,
  path: string,
  maxLength: number,
  issues: AiSemanticContextIssue[],
): void {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    issue(issues, path, "SAFE_TEXT_REQUIRED", "必须使用长度合规的业务文本");
  } else if (!aiSemanticContextTextIsSafe(value)) {
    issue(issues, path, "UNSAFE_TEXT_FORBIDDEN", "业务文本包含上下文禁止内容");
  }
}

function nullableText(
  value: unknown,
  path: string,
  maxLength: number,
  issues: AiSemanticContextIssue[],
): void {
  if (value === null) return;
  requiredText(value, path, maxLength, issues);
}

function duplicate(
  values: Set<string>,
  value: string,
  path: string,
  code: string,
  issues: AiSemanticContextIssue[],
): void {
  if (!value) return;
  if (values.has(value)) issue(issues, path, code, "业务编码重复");
  values.add(value);
}

function rejectUnknownKeys(
  input: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  issues: AiSemanticContextIssue[],
): void {
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      issue(
        issues,
        path ? `${path}.${key}` : key,
        "UNKNOWN_FIELD",
        "字段不在 AI 上下文白名单中",
      );
    }
  }
}

function issue(
  issues: AiSemanticContextIssue[],
  path: string,
  code: string,
  message: string,
): void {
  issues.push({ path, code, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
