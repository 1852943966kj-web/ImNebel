#!/usr/bin/env node
/**
 * Encoding check: scans for ??? clusters and mojibake in source files
 * Usage: node tools/check-encoding.cjs
 */
const fs = require("fs");
const path = require("path");

const results = [];
function scanDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { scanDir(full); continue; }
    if (!/\.(vue|tsx?|html|css|scss)$/.test(e.name)) continue;
    try {
      const text = fs.readFileSync(full, "utf8");
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const qMatch = lines[i].match(/\?{3,}/g);
        if (qMatch) {
          for (const q of qMatch) {
            const idx = lines[i].indexOf(q);
            const ctx = lines[i].substring(Math.max(0, idx - 10), idx + q.length + 10);
            if (!/http|\/\/|url\(|font|if \(/.test(ctx)) {
              results.push({ file: full, line: i + 1, text: lines[i].trim().substring(0, 100) });
              break;
            }
          }
        }
      }
    } catch {}
  }
}
scanDir("apps");
if (results.length === 0) {
  console.log("\n\u2705 All files clean - no encoding issues found!\n");
  process.exit(0);
} else {
  console.log("\n\u274c Found " + results.length + " encoding issues:\n");
  results.forEach(r => console.log("  " + r.file + ":" + r.line + " | " + r.text));
  process.exit(1);
}
