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

function collectExportedTypes(files) {
  const map = new Map();
  const re = /^export\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b(?!\s*=?\s*\{[^}]*\})/gm;
  for (const file of files) {
    const content = readFileSync(path.join(ROOT, file), 'utf8');
    let match;
    while ((match = re.exec(content)) !== null) {
      const name = match[1];
      const existing = map.get(name) ?? [];
      existing.push(file);
      map.set(name, existing);
    }
  }
  return map;
}

const errors = [];

// 1. Prevent duplicate exported DTO types between server/ and src/services/
const serverTypes = collectExportedTypes(listSourceFiles('server'));
const serviceTypes = collectExportedTypes(listSourceFiles('src/services'));

for (const [name, serverFiles] of serverTypes.entries()) {
  const clientFiles = serviceTypes.get(name);
  if (clientFiles) {
    errors.push(
      `Duplicate exported type "${name}" in ${serverFiles.join(', ')} and ${clientFiles.join(', ')}. Move shared DTOs to src/domain/.`,
    );
  }
}

// 2. Flag wildcard postMessage(..., '*') targets in source files
const wildcardRe = /\.postMessage\([^,\n]+,\s*['"]\*['"]\s*\)/g;
for (const file of [...listSourceFiles('server'), ...listSourceFiles('src')]) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  if (wildcardRe.test(content)) {
    errors.push(
      `Wildcard postMessage target "*" in ${file}. Specify an explicit target origin instead.`,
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
