import {
  AI_HTML_RUNTIME_PROTOCOL_VERSION,
  AI_HTML_RUNTIME_SOURCE,
} from "../../packages/schemas/src/ai-html-runtime";

export const AI_HTML_SANDBOX_EXPECTED_ORIGIN = "null" as const;
export const AI_HTML_SANDBOX_PERMISSIONS = "allow-scripts" as const;

export type AiHtmlSandboxDocumentInput = {
  dashboardId: string;
  artifactVersion: string;
  parentOrigin: string;
  html: string;
  styles: string;
  trustedScript: string;
  platformScript?: string;
};

const SAFE_DASHBOARD_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const REMOVE_HTML_TAGS = new Set([
  "applet",
  "base",
  "embed",
  "frame",
  "frameset",
  "iframe",
  "link",
  "math",
  "meta",
  "noscript",
  "object",
  "script",
  "style",
  "template",
]);
const UNWRAP_HTML_TAGS = new Set(["form"]);
const REMOVE_SVG_TAGS = new Set([
  "animate",
  "animatemotion",
  "animatetransform",
  "discard",
  "foreignobject",
  "script",
  "set",
]);
const URL_ATTRIBUTES = new Set([
  "action",
  "background",
  "cite",
  "data",
  "formaction",
  "href",
  "manifest",
  "ping",
  "poster",
  "src",
  "srcdoc",
  "srcset",
  "xlink:href",
]);
const DROP_ATTRIBUTES = new Set([
  "crossorigin",
  "http-equiv",
  "integrity",
  "nonce",
  "referrerpolicy",
  "target",
]);
const UNSAFE_INLINE_STYLE_PATTERN =
  /url\s*\(|@import|expression\s*\(|javascript:|-moz-binding|behavior\s*:/i;

export function sanitizeAiHtmlMarkup(html: string): string {
  if (typeof html !== "string")
    throw new TypeError("AI HTML markup must be a string");
  const parser = new DOMParser();
  const documentNode = parser.parseFromString(
    "<!doctype html><html><body></body></html>",
    "text/html",
  );
  const template = documentNode.createElement("template");
  template.innerHTML = html;

  const elements = Array.from(template.content.querySelectorAll("*"));
  elements.forEach((element) => {
    const tagName = element.localName.toLowerCase();
    const isSvg = element.namespaceURI === "http://www.w3.org/2000/svg";
    if (
      REMOVE_HTML_TAGS.has(tagName) ||
      (isSvg && REMOVE_SVG_TAGS.has(tagName))
    ) {
      element.remove();
      return;
    }
    if (UNWRAP_HTML_TAGS.has(tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
      return;
    }

    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || DROP_ATTRIBUTES.has(name)) {
        element.removeAttribute(attribute.name);
        return;
      }
      if (name === "style" && UNSAFE_INLINE_STYLE_PATTERN.test(value)) {
        element.removeAttribute(attribute.name);
        return;
      }
      if (!URL_ATTRIBUTES.has(name)) return;
      if (
        (name === "href" || name === "xlink:href") &&
        isSafeFragmentReference(value)
      )
        return;
      if ((name === "src" || name === "poster") && isSafeDataMedia(value))
        return;
      element.removeAttribute(attribute.name);
    });
  });

  return template.innerHTML;
}

export function buildAiHtmlSandboxSrcdoc(
  input: AiHtmlSandboxDocumentInput,
): string {
  assertSandboxDocumentInput(input);

  const nonce = createScriptNonce();
  const csp = buildAiHtmlSandboxCsp(nonce);
  const context = serializeForInlineScript({
    source: AI_HTML_RUNTIME_SOURCE,
    protocolVersion: AI_HTML_RUNTIME_PROTOCOL_VERSION,
    dashboardId: input.dashboardId,
    artifactVersion: input.artifactVersion,
    parentOrigin: input.parentOrigin,
  });
  const styles = escapeRawTextEndTag(input.styles, "style");
  const trustedScript = escapeRawTextEndTag(input.trustedScript, "script");
  const platformScript = escapeRawTextEndTag(
    input.platformScript || "",
    "script",
  );

  const bootstrap = `
(() => {
  'use strict';
  const context = Object.freeze(${context});
  let sequence = 0;
  const pendingQueries = new Map();
  const safeIdPattern = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
  const selectedBlockClass = 'sanqingqi-ai-block-selected';

  const normalizePayload = (payload) => (
    payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  );
  const errorMessage = (value) => {
    const text = value instanceof Error ? value.message : String(value || 'Unknown runtime error');
    return text.slice(0, 240) || 'Unknown runtime error';
  };
  const nextRequestId = (prefix) => {
    sequence += 1;
    return prefix + '_' + Date.now() + '_' + sequence;
  };
  const send = (type, payload, fields) => {
    const extra = normalizePayload(fields);
    const message = {
      source: context.source,
      protocolVersion: context.protocolVersion,
      type,
      dashboardId: context.dashboardId,
      artifactVersion: context.artifactVersion,
      requestId: typeof extra.requestId === 'string' ? extra.requestId : nextRequestId('runtime'),
      payload: normalizePayload(payload),
    };
    if (typeof extra.queryId === 'string') message.queryId = extra.queryId;
    if (typeof extra.blockId === 'string') message.blockId = extra.blockId;
    try {
      window.parent.postMessage(message, context.parentOrigin);
    } catch (_) {
      // The sandbox must remain usable even when its host has already gone away.
    }
  };
  const queryError = (code, message) => {
    const error = new Error(String(message || 'Query failed').slice(0, 240));
    error.code = code;
    return error;
  };
  const cleanupQuery = (pending) => {
    clearTimeout(pending.timeoutHandle);
    if (pending.signal && pending.abortHandler) {
      pending.signal.removeEventListener('abort', pending.abortHandler);
    }
  };
  const focusBlock = (blockId) => {
    if (!safeIdPattern.test(String(blockId || ''))) return false;
    const current = document.querySelector('.' + selectedBlockClass);
    if (current) current.classList.remove(selectedBlockClass);
    const block = document.querySelector('[data-ai-block-id="' + blockId + '"]');
    if (!block) return false;
    block.classList.add(selectedBlockClass);
    block.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    return true;
  };
  const query = (queryId, payload, options) => {
    if (!safeIdPattern.test(String(queryId || ''))) {
      return Promise.reject(queryError('QUERY_ID_INVALID', 'queryId format is invalid'));
    }
    const queryPayload = normalizePayload(payload);
    const queryOptions = normalizePayload(options);
    const requestedTimeout = Number(queryOptions.timeoutMs || 10000);
    const timeoutMs = Number.isFinite(requestedTimeout)
      ? Math.min(60000, Math.max(100, Math.trunc(requestedTimeout)))
      : 10000;
    const signal = queryOptions.signal && typeof queryOptions.signal === 'object'
      ? queryOptions.signal
      : null;
    if (signal?.aborted) return Promise.reject(queryError('QUERY_CANCELLED', 'Query was cancelled'));

    const requestId = nextRequestId('query');
    return new Promise((resolve, reject) => {
      const pending = {
        queryId,
        resolve,
        reject,
        signal,
        abortHandler: null,
        timeoutHandle: 0,
      };
      const cancel = (code, message, reason) => {
        if (pendingQueries.get(requestId) !== pending) return;
        pendingQueries.delete(requestId);
        cleanupQuery(pending);
        send('BI_QUERY_CANCEL', { reason }, { requestId, queryId });
        reject(queryError(code, message));
      };
      pending.timeoutHandle = window.setTimeout(
        () => cancel('QUERY_CLIENT_TIMEOUT', 'Query response timed out', 'timeout'),
        timeoutMs,
      );
      if (signal) {
        pending.abortHandler = () => cancel('QUERY_CANCELLED', 'Query was cancelled', 'abort');
        signal.addEventListener('abort', pending.abortHandler, { once: true });
      }
      pendingQueries.set(requestId, pending);
      send('BI_QUERY_REQUEST', queryPayload, { requestId, queryId });
    });
  };

  const runtime = Object.freeze({
    context: Object.freeze({
      dashboardId: context.dashboardId,
      artifactVersion: context.artifactVersion,
      protocolVersion: context.protocolVersion,
    }),
    ready(payload) {
      send('BI_RUNTIME_READY', normalizePayload(payload));
    },
    reportError(value, details) {
      send('BI_RUNTIME_ERROR', {
        ...normalizePayload(details),
        message: errorMessage(value),
      });
    },
    query,
  });

  Object.defineProperty(window, 'SanqingqiBI', {
    value: runtime,
    configurable: false,
    enumerable: false,
    writable: false,
  });

  window.addEventListener('error', (event) => {
    runtime.reportError(event.error || event.message, {
      kind: 'error',
      line: Number(event.lineno || 0),
      column: Number(event.colno || 0),
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    runtime.reportError(event.reason, { kind: 'unhandledrejection' });
  });
  window.addEventListener('message', (event) => {
    if (!event.isTrusted || event.source !== window.parent || event.origin !== context.parentOrigin) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || Array.isArray(message)) return;
    if (message.source !== context.source || message.protocolVersion !== context.protocolVersion) return;
    if (message.dashboardId !== context.dashboardId || message.artifactVersion !== context.artifactVersion) return;
    if (message.type === 'BI_BLOCK_FOCUS') {
      if (!safeIdPattern.test(String(message.requestId || '')) || !safeIdPattern.test(String(message.blockId || ''))) return;
      focusBlock(message.blockId);
      return;
    }
    if (message.type !== 'BI_QUERY_RESULT' && message.type !== 'BI_QUERY_ERROR') return;
    if (!safeIdPattern.test(String(message.requestId || '')) || !safeIdPattern.test(String(message.queryId || ''))) return;
    const pending = pendingQueries.get(message.requestId);
    if (!pending || pending.queryId !== message.queryId) return;

    pendingQueries.delete(message.requestId);
    cleanupQuery(pending);
    const payload = normalizePayload(message.payload);
    if (message.type === 'BI_QUERY_RESULT') {
      pending.resolve(payload);
      return;
    }
    pending.reject(queryError(
      typeof payload.code === 'string' ? payload.code : 'QUERY_FAILED',
      typeof payload.message === 'string' ? payload.message : 'Query failed',
    ));
  });
  document.addEventListener('submit', (event) => event.preventDefault(), true);
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const block = target?.closest('[data-ai-block-id]');
    const blockId = block?.getAttribute('data-ai-block-id') || '';
    if (!safeIdPattern.test(blockId) || !focusBlock(blockId)) return;
    const rect = block.getBoundingClientRect();
    send('BI_BLOCK_SELECTED', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    }, { blockId });
  }, true);
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!target) return;
    const href = target.getAttribute('href') || '';
    if (!href.startsWith('#')) event.preventDefault();
  }, true);
  window.addEventListener('DOMContentLoaded', () => {
    const selectionStyle = document.createElement('style');
    selectionStyle.textContent = '.' + selectedBlockClass
      + ' { outline: 2px solid #1677ff !important; outline-offset: 3px !important; }';
    document.head.append(selectionStyle);
    runtime.ready({ phase: 'dom-ready', runtimeOrigin: window.location.origin });
  }, { once: true });
})();`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="referrer" content="no-referrer">
  <script nonce="${nonce}">${bootstrap}</script>
  <style>${styles}</style>
</head>
<body>
${input.html}
  ${platformScript ? `<script nonce="${nonce}">${platformScript}</script>` : ""}
  <script nonce="${nonce}">${trustedScript}</script>
</body>
</html>`;
}

function assertSandboxDocumentInput(input: AiHtmlSandboxDocumentInput) {
  if (!input || typeof input !== "object")
    throw new TypeError("sandbox document input is required");
  if (!SAFE_DASHBOARD_ID_PATTERN.test(String(input.dashboardId ?? ""))) {
    throw new TypeError("dashboardId must be a safe identifier");
  }
  if (!isBoundedText(input.artifactVersion, 256)) {
    throw new TypeError("artifactVersion must be 1-256 non-control characters");
  }
  if (!isHttpOrigin(input.parentOrigin)) {
    throw new TypeError("parentOrigin must be an exact HTTP(S) origin");
  }
  (["html", "styles", "trustedScript"] as const).forEach((key) => {
    if (typeof input[key] !== "string")
      throw new TypeError(`${key} must be a string`);
  });
  if (
    input.platformScript !== undefined &&
    typeof input.platformScript !== "string"
  ) {
    throw new TypeError("platformScript must be a string");
  }
}

function buildAiHtmlSandboxCsp(nonce: string) {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "script-src-attr 'none'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "media-src data: blob:",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
  ].join("; ");
}

function createScriptNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join(
    "",
  );
}

function isBoundedText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    !/[\u0000-\u001f]/.test(value)
  );
}

function isHttpOrigin(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === value &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

function isSafeFragmentReference(value: string) {
  return /^#[A-Za-z][A-Za-z0-9_.:-]{0,127}$/.test(value);
}

function isSafeDataMedia(value: string) {
  return /^data:(?:image\/(?:avif|gif|jpeg|png|webp)|audio\/(?:mpeg|ogg|wav)|video\/(?:mp4|ogg|webm));base64,[A-Za-z0-9+/=\s]+$/i.test(
    value,
  );
}

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeRawTextEndTag(
  value: string,
  tagName: "script" | "style",
): string {
  return value.replace(new RegExp(`</${tagName}`, "gi"), `<\\/${tagName}`);
}
