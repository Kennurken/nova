// Fails when the gzipped JS and CSS of a built web app exceed the budget.
// Usage: node .github/scripts/bundle-size.mjs <dist dir> <limit in KB>
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const [dir = "apps/web/dist", limitArg = "250"] = process.argv.slice(2);
const limitKb = Number(limitArg);

function* walk(path) {
  for (const name of readdirSync(path)) {
    const full = join(path, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

let total = 0;
const rows = [];
for (const file of walk(dir)) {
  if (!/\.(js|mjs|css)$/.test(file)) continue;
  const size = gzipSync(readFileSync(file)).length;
  total += size;
  rows.push([file, size]);
}

rows.sort((a, b) => b[1] - a[1]);
for (const [file, size] of rows) console.log(`${(size / 1024).toFixed(1).padStart(8)} KB  ${file}`);

const totalKb = total / 1024;
console.log(`${totalKb.toFixed(1).padStart(8)} KB  total gzip (limit ${limitKb} KB)`);

if (rows.length === 0) {
  console.error(`No JS or CSS found in ${dir}`);
  process.exit(1);
}
if (totalKb > limitKb) {
  console.error(`Bundle is over budget by ${(totalKb - limitKb).toFixed(1)} KB`);
  process.exit(1);
}
