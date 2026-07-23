import {
  validateAiHtmlArtifactManifest,
  type AiHtmlArtifactManifest,
  type AiHtmlContractIssue,
  type AiHtmlValidationResult,
} from "./ai-html-runtime.js";
import {
  AI_HTML_GENERATION_MAX_HTML_BYTES,
  AI_HTML_GENERATION_MAX_STYLES_BYTES,
  validateAiHtmlInteractionPlan,
  type AiHtmlInteractionPlan,
} from "./ai-html-generation.js";
import { stableFingerprint } from "./dashboard-sync.js";

export const AI_HTML_SECURE_ASSET_SCHEMA_VERSION = 1 as const;
export const AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION =
  "ai-html-runtime.v1" as const;
export const AI_HTML_SECURITY_POLICY_VERSION = "ai-html-security.v1" as const;
export const AI_HTML_SECURE_MAX_TRUSTED_RUNTIME_BYTES = 512 * 1024;

export type AiHtmlCspResourceManifest = {
  defaultSrc: "none";
  scriptSrc: "nonce";
  scriptSrcAttr: "none";
  styleSrc: "inline";
  imageSrc: Array<"data" | "blob">;
  fontSrc: Array<"data">;
  mediaSrc: Array<"data" | "blob">;
  connectSrc: "none";
  objectSrc: "none";
  baseUri: "none";
  formAction: "none";
  frameSrc: "none";
  workerSrc: "none";
};

export type AiHtmlSecureAssetFingerprints = {
  candidate: string;
  html: string;
  styles: string;
  interactionPlan: string;
  trustedRuntime: string;
  manifest: string;
  csp: string;
  bundle: string;
};

export type AiHtmlSecureAssetBundle = {
  schemaVersion: typeof AI_HTML_SECURE_ASSET_SCHEMA_VERSION;
  securityPolicyVersion: typeof AI_HTML_SECURITY_POLICY_VERSION;
  compilerVersion: typeof AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION;
  html: string;
  styles: string;
  interactionPlan: AiHtmlInteractionPlan;
  trustedRuntime: string;
  manifest: AiHtmlArtifactManifest;
  csp: AiHtmlCspResourceManifest;
  fingerprints: AiHtmlSecureAssetFingerprints;
};

export type AiHtmlSecureAssetBundleFingerprintInput = Omit<
  AiHtmlSecureAssetBundle,
  "fingerprints"
> & {
  fingerprints: Omit<AiHtmlSecureAssetFingerprints, "bundle">;
};

const ROOT_KEYS = new Set([
  "schemaVersion",
  "securityPolicyVersion",
  "compilerVersion",
  "html",
  "styles",
  "interactionPlan",
  "trustedRuntime",
  "manifest",
  "csp",
  "fingerprints",
]);
const CSP_KEYS = new Set([
  "defaultSrc",
  "scriptSrc",
  "scriptSrcAttr",
  "styleSrc",
  "imageSrc",
  "fontSrc",
  "mediaSrc",
  "connectSrc",
  "objectSrc",
  "baseUri",
  "formAction",
  "frameSrc",
  "workerSrc",
]);
const FINGERPRINT_KEYS = new Set([
  "candidate",
  "html",
  "styles",
  "interactionPlan",
  "trustedRuntime",
  "manifest",
  "csp",
  "bundle",
]);
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;

export function defaultAiHtmlCspResourceManifest(): AiHtmlCspResourceManifest {
  return {
    defaultSrc: "none",
    scriptSrc: "nonce",
    scriptSrcAttr: "none",
    styleSrc: "inline",
    imageSrc: ["data", "blob"],
    fontSrc: ["data"],
    mediaSrc: ["data", "blob"],
    connectSrc: "none",
    objectSrc: "none",
    baseUri: "none",
    formAction: "none",
    frameSrc: "none",
    workerSrc: "none",
  };
}

export function validateAiHtmlSecureAssetBundle(
  input: unknown,
): AiHtmlValidationResult<AiHtmlSecureAssetBundle> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid("SECURE_ASSET_OBJECT_REQUIRED", "安全资产包必须是对象");
  }
  rejectUnknownKeys(input, ROOT_KEYS, "", issues);
  if (input.schemaVersion !== AI_HTML_SECURE_ASSET_SCHEMA_VERSION) {
    issue(
      issues,
      "schemaVersion",
      "SECURE_ASSET_VERSION_UNSUPPORTED",
      "安全资产版本不受支持",
    );
  }
  if (input.securityPolicyVersion !== AI_HTML_SECURITY_POLICY_VERSION) {
    issue(
      issues,
      "securityPolicyVersion",
      "SECURITY_POLICY_VERSION_INVALID",
      "安全策略版本无效",
    );
  }
  if (input.compilerVersion !== AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION) {
    issue(
      issues,
      "compilerVersion",
      "RUNTIME_COMPILER_VERSION_INVALID",
      "运行时编译器版本无效",
    );
  }
  requiredText(input.html, "html", AI_HTML_GENERATION_MAX_HTML_BYTES, issues);
  requiredText(
    input.styles,
    "styles",
    AI_HTML_GENERATION_MAX_STYLES_BYTES,
    issues,
  );
  requiredText(
    input.trustedRuntime,
    "trustedRuntime",
    AI_HTML_SECURE_MAX_TRUSTED_RUNTIME_BYTES,
    issues,
  );

  const interactionPlan = validateAiHtmlInteractionPlan(input.interactionPlan);
  if (!interactionPlan.ok) {
    interactionPlan.issues.forEach((planIssue) =>
      issue(issues, planIssue.path, planIssue.code, planIssue.message),
    );
  }

  const manifest = validateAiHtmlArtifactManifest(input.manifest);
  if (!manifest.ok) {
    manifest.issues.forEach((manifestIssue) =>
      issue(
        issues,
        manifestIssue.path ? `manifest.${manifestIssue.path}` : "manifest",
        manifestIssue.code,
        manifestIssue.message,
      ),
    );
  } else if (
    manifest.value.runtime.compilerVersion !==
    AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION
  ) {
    issue(
      issues,
      "manifest.runtime.compilerVersion",
      "MANIFEST_COMPILER_VERSION_MISMATCH",
      "manifest 必须声明实际平台编译器版本",
    );
  } else if (manifest.value.libraries.length !== 0) {
    issue(
      issues,
      "manifest.libraries",
      "SECURE_ASSET_LIBRARIES_FORBIDDEN",
      "当前安全策略不允许第三方运行库",
    );
  }
  validateCsp(input.csp, issues);
  validateFingerprints(input.fingerprints, issues);
  if (issues.length === 0) {
    validateFingerprintValues(input as AiHtmlSecureAssetBundle, issues);
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlSecureAssetBundle };
}

export function aiHtmlSecureAssetBundleFingerprintInput(
  bundle: AiHtmlSecureAssetBundle,
): AiHtmlSecureAssetBundleFingerprintInput {
  return {
    schemaVersion: bundle.schemaVersion,
    securityPolicyVersion: bundle.securityPolicyVersion,
    compilerVersion: bundle.compilerVersion,
    html: bundle.html,
    styles: bundle.styles,
    interactionPlan: bundle.interactionPlan,
    trustedRuntime: bundle.trustedRuntime,
    manifest: bundle.manifest,
    csp: bundle.csp,
    fingerprints: {
      candidate: bundle.fingerprints.candidate,
      html: bundle.fingerprints.html,
      styles: bundle.fingerprints.styles,
      interactionPlan: bundle.fingerprints.interactionPlan,
      trustedRuntime: bundle.fingerprints.trustedRuntime,
      manifest: bundle.fingerprints.manifest,
      csp: bundle.fingerprints.csp,
    },
  };
}

function validateCsp(input: unknown, issues: AiHtmlContractIssue[]): void {
  const expected = defaultAiHtmlCspResourceManifest();
  if (!isRecord(input)) {
    issue(issues, "csp", "CSP_OBJECT_REQUIRED", "CSP 资源清单必须是对象");
    return;
  }
  rejectUnknownKeys(input, CSP_KEYS, "csp", issues);
  Object.entries(expected).forEach(([key, value]) => {
    if (JSON.stringify(input[key]) !== JSON.stringify(value)) {
      issue(issues, `csp.${key}`, "CSP_POLICY_INVALID", "CSP 资源策略不能放宽");
    }
  });
}

function validateFingerprints(
  input: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    issue(
      issues,
      "fingerprints",
      "FINGERPRINTS_OBJECT_REQUIRED",
      "指纹集合必须是对象",
    );
    return;
  }
  rejectUnknownKeys(input, FINGERPRINT_KEYS, "fingerprints", issues);
  FINGERPRINT_KEYS.forEach((key) => {
    if (!SHA256_PATTERN.test(String(input[key] ?? ""))) {
      issue(
        issues,
        `fingerprints.${key}`,
        "SHA256_FINGERPRINT_REQUIRED",
        "必须使用 SHA-256 指纹",
      );
    }
  });
}

function validateFingerprintValues(
  bundle: AiHtmlSecureAssetBundle,
  issues: AiHtmlContractIssue[],
): void {
  const expected: Omit<AiHtmlSecureAssetFingerprints, "candidate" | "bundle"> =
    {
      html: stableFingerprint(bundle.html),
      styles: stableFingerprint(bundle.styles),
      interactionPlan: stableFingerprint(bundle.interactionPlan),
      trustedRuntime: stableFingerprint(bundle.trustedRuntime),
      manifest: stableFingerprint(bundle.manifest),
      csp: stableFingerprint(bundle.csp),
    };
  Object.entries(expected).forEach(([key, fingerprint]) => {
    if (bundle.fingerprints[key as keyof typeof expected] !== fingerprint) {
      issue(
        issues,
        `fingerprints.${key}`,
        "CONTENT_FINGERPRINT_MISMATCH",
        `${key} 内容指纹不匹配`,
      );
    }
  });
  const bundleFingerprint = stableFingerprint(
    aiHtmlSecureAssetBundleFingerprintInput(bundle),
  );
  if (bundle.fingerprints.bundle !== bundleFingerprint) {
    issue(
      issues,
      "fingerprints.bundle",
      "BUNDLE_FINGERPRINT_MISMATCH",
      "正式资产包指纹不匹配",
    );
  }
}

function requiredText(
  value: unknown,
  path: string,
  maxBytes: number,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !value.trim()) {
    issue(issues, path, "SECURE_ASSET_TEXT_REQUIRED", `${path} 必须是非空文本`);
    return;
  }
  if (utf8Bytes(value) > maxBytes) {
    issue(
      issues,
      path,
      "SECURE_ASSET_TEXT_TOO_LARGE",
      `${path} 不能超过 ${maxBytes} 字节`,
    );
  }
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function rejectUnknownKeys(
  input: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  Object.keys(input).forEach((key) => {
    if (!allowed.has(key)) {
      issue(
        issues,
        path ? `${path}.${key}` : key,
        "UNKNOWN_FIELD",
        `不支持字段 ${key}`,
      );
    }
  });
}

function issue(
  issues: AiHtmlContractIssue[],
  path: string,
  code: string,
  message: string,
): void {
  issues.push({ path, code, message });
}

function invalid<T>(code: string, message: string): AiHtmlValidationResult<T> {
  return { ok: false, issues: [{ path: "", code, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
