#!/usr/bin/env node
/**
 * Encoding check for active source files.
 *
 * It deliberately scans active app/tool code only. Historical reports and
 * archived backups may contain old mojibake and should be cleaned separately.
 */
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const SCAN_ROOTS = ["."];
const TEXT_FILE_RE = /\.(vue|tsx?|jsx?|mjs|cjs|json|html|css|scss|less|md|sql|py)$/;
const TEXT_FILE_NAMES = new Set([
  ".editorconfig",
  ".gitattributes",
  ".gitignore",
]);
const SKIP_DIRS = new Set([
  ".git",
  ".cache",
  ".vite",
  ".superpowers",
  ".tmp-chart-config-test",
  ".tmp-dashboard-interactions-test",
  "backup-v1-original-20260615",
  "coverage",
  "dist",
  "node_modules",
  "screenshots",
  "uploads",
]);
const SKIP_FILES = new Set([
  "package-lock.json",
  "tsconfig.tsbuildinfo",
]);
const SKIP_FILE_PATTERNS = [
  /^temp_.*\.(js|ts|txt)$/,
  /^_temp_.*\.(js|ts|txt)$/,
  /^api_test.*\.js$/,
  /^diagnose-.*\.js$/,
  /^e2e_.*\.js$/,
  /^phase_e_.*\.js$/,
  /^runtime-.*\.js$/,
];

const BAD_TOKENS = [
  "\u951f",
  "\u93c2\u56e6\u4eab",
  "\u5df8\u8336",
  "\u704f\u6c2d",
  "\u7459\uff46",
  "\u934f",
  "\u934f\u5c7e",
  "\u7039\u5c7e",
  "\u8930\u638a",
  "\u7025\u785c",
  "\u7f02\u681e",
  "\u6d93\u5d88",
  "\u6d60\u544e",
  "\u5a34\u72b2",
  "\u95ba",
  "\u8119",
  "\u8117",
  "\u5fd9\u8063",
  "\u732b\u9686",
  "\u9356\u54c4\u7159\u7459\u52eb\u57af",
  "\u9357\u5e9d\u7b22",
  "\u95c2\u3125\u7c35\u7459\u52eb\u57af",
];

const results = [];

function shouldSkipEntry(entryName) {
  return (
    /\.bak($|\.|[0-9])/.test(entryName) ||
    SKIP_FILES.has(entryName) ||
    SKIP_FILE_PATTERNS.some((pattern) => pattern.test(entryName))
  );
}

function isTextFile(entryName) {
  return TEXT_FILE_NAMES.has(entryName) || TEXT_FILE_RE.test(entryName);
}

function isBadChar(char) {
  const code = char.codePointAt(0);
  return code === 0xfffd || (code >= 0x80 && code <= 0x9f) || (code >= 0xe000 && code <= 0xf8ff);
}

function inspectLine(line) {
  for (const char of line) {
    if (isBadChar(char)) return "bad-unicode-char";
  }
  for (const token of BAD_TOKENS) {
    if (line.includes(token)) return "mojibake-token:" + token;
  }
  return "";
}

function isAllowedSuspiciousLine(file, line) {
  const relativeFile = path.relative(ROOT, file).replace(/\\/g, "/");
  return (
    relativeFile.endsWith(".md") &&
    line.includes("\u951f\u65a4\u62f7") &&
    (line.includes("\u4e71\u7801") || line.includes("\u7f16\u7801\u68c0\u67e5"))
  );
}

function scanFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    results.push({ file, line: 0, reason: "utf8-read-failed", text: error.message });
    return;
  }
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const reason = inspectLine(lines[index]);
    if (reason && !isAllowedSuspiciousLine(file, lines[index])) {
      results.push({
        file,
        line: index + 1,
        reason,
        text: lines[index].trim().slice(0, 160),
      });
    }
  }
}

function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || shouldSkipEntry(entry.name)) continue;
      scanDir(full);
    } else if (!shouldSkipEntry(entry.name) && isTextFile(entry.name)) {
      scanFile(full);
    }
  }
}

for (const scanRoot of SCAN_ROOTS) {
  scanDir(path.join(ROOT, scanRoot));
}

if (results.length > 0) {
  console.log("\nEncoding check failed. Found " + results.length + " suspicious lines:\n");
  for (const item of results.slice(0, 80)) {
    console.log("  " + path.relative(ROOT, item.file) + ":" + item.line + " [" + item.reason + "] " + item.text);
  }
  if (results.length > 80) {
    console.log("  ... and " + (results.length - 80) + " more");
  }
  process.exit(1);
}

console.log("\nEncoding check passed. Active source files look clean.\n");
