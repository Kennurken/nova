// Fails when a built web app goes over its gzip budgets:
// - total: every JS and CSS file in the build, lazy chunks included;
// - startup: the JS that index.html loads before first render (module scripts and their
//   modulepreload links). Lazy import() chunks are not part of it.
// Usage: node .github/scripts/bundle-size.mjs <dist dir> <total limit KB> [<startup JS limit KB>]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { gzipSync } from "node:zlib";

const [dir = "apps/web/dist", limitArg = "350", startupArg] = process.argv.slice(2);
const limitKb = Number(limitArg);
const startupLimitKb = startupArg === undefined ? undefined : Number(startupArg);

function* walk(path) {
  for (const name of readdirSync(path)) {
    const full = join(path, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

// "/assets/index-abc.js" or "./assets/index-abc.js" -> "assets/index-abc.js"
function localPath(url) {
  return url.replace(/^\.?\//, "").split(/[?#]/)[0];
}

// JS files that index.html starts loading right away.
function startupScripts(html) {
  const files = new Set();
  for (const tag of html.match(/<(script|link)\b[^>]*>/gi) ?? []) {
    const isModuleScript = /^<script/i.test(tag) && /\btype=["']?module\b/i.test(tag);
    const isPreload = /^<link/i.test(tag) && /\brel=["']?modulepreload\b/i.test(tag);
    const url = tag.match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1];
    if ((isModuleScript || isPreload) && url && !/^[a-z]+:\/\//i.test(url))
      files.add(localPath(url));
  }
  return files;
}

const kb = (bytes) => bytes / 1024;
const fmt = (bytes) => kb(bytes).toFixed(1).padStart(8);
const toPosix = (file) => relative(dir, file).split(sep).join("/");

let total = 0;
const rows = [];
for (const file of walk(dir)) {
  if (!/\.(js|mjs|css)$/.test(file)) continue;
  const size = gzipSync(readFileSync(file)).length;
  total += size;
  rows.push([toPosix(file), size]);
}

if (rows.length === 0) {
  console.error(`No JS or CSS found in ${dir}`);
  process.exit(1);
}

const indexPath = join(dir, "index.html");
const startup = existsSync(indexPath) ? startupScripts(readFileSync(indexPath, "utf8")) : new Set();
const sizes = new Map(rows);
const missing = [...startup].filter((file) => !sizes.has(file));
const startupTotal = [...startup].reduce((sum, file) => sum + (sizes.get(file) ?? 0), 0);

rows.sort((a, b) => b[1] - a[1]);
for (const [file, size] of rows) {
  console.log(`${fmt(size)} KB  ${startup.has(file) ? "startup" : "       "}  ${file}`);
}
console.log(`${fmt(total)} KB  total gzip (limit ${limitKb} KB)`);
const startupLimitText = startupLimitKb === undefined ? "no limit" : `limit ${startupLimitKb} KB`;
console.log(
  `${fmt(startupTotal)} KB  startup JS gzip, ${startup.size} file(s) from index.html (${startupLimitText})`,
);

let failed = false;
if (kb(total) > limitKb) {
  console.error(`Bundle is over budget by ${(kb(total) - limitKb).toFixed(1)} KB`);
  failed = true;
}
if (startupLimitKb !== undefined) {
  if (startup.size === 0) {
    console.error(`No module scripts found in ${indexPath}: cannot check the startup budget`);
    failed = true;
  } else if (missing.length > 0) {
    console.error(`index.html loads files that are not in the build: ${missing.join(", ")}`);
    failed = true;
  } else if (kb(startupTotal) > startupLimitKb) {
    console.error(
      `Startup JS is over budget by ${(kb(startupTotal) - startupLimitKb).toFixed(1)} KB`,
    );
    failed = true;
  }
}
if (failed) process.exit(1);
