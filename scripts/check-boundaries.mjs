import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function listSourceFiles(dir) {
  const fullDir = path.join(ROOT, dir);
  const results = [];
  for (const entry of readdirSync(fullDir, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listSourceFiles(rel));
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx')
    ) {
      results.push(rel);
    }
  }
  return results;
}

const errors = [];
const srcFiles = listSourceFiles('src');

// 1. Flag wildcard postMessage(..., '*') targets in source files
const wildcardRe = /\.postMessage\([^,\n]+,\s*['"]\*['"]\s*\)/g;
for (const file of srcFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  if (wildcardRe.test(content)) {
    errors.push(
      `Wildcard postMessage target "*" in ${file}. Specify an explicit target origin instead.`,
    );
  }
}

// 2. Prevent legacy backend /api/ references in the zero-backend client codebase
const apiRe = /['"`]\/api\//g;
for (const file of srcFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  if (apiRe.test(content)) {
    errors.push(
      `Legacy "/api/" reference found in ${file}. Bookshelf Beaver is zero-backend.`,
    );
  }
}

if (errors.length > 0) {
  console.error('Boundary checks failed:\n');
  for (const err of errors) {
    console.error(`- ${err}`);
  }
  process.exit(1);
}

console.log('Boundary checks passed.');
