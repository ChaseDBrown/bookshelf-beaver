import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

// 2. Prevent legacy backend /api/ and retired IGDB references in the zero-backend client codebase
const apiRe = /['"`]\/api\//g;
const igdbRe = /\bigdb\b/i;
for (const file of srcFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  if (apiRe.test(content)) {
    errors.push(
      `Legacy "/api/" reference found in ${file}. Bookshelf Beaver is zero-backend.`,
    );
  }
  if (igdbRe.test(content)) {
    errors.push(
      `Retired IGDB reference found in ${file}. Video Game lookups use Wikidata.`,
    );
  }
}

// 3. Enforce service/domain boundaries inside UI components and App.tsx
const componentFiles = srcFiles.filter((file) =>
  file.startsWith(path.join('src', 'components') + path.sep),
);
const uiFiles = [...componentFiles, path.join('src', 'App.tsx')].filter((file) =>
  srcFiles.includes(file),
);

const forbiddenComponentImports = [
  {
    pattern: /from\s+['"][^'"]*services\/GoogleDriveService['"]/,
    message:
      'Direct GoogleDriveService import in component. Go through BackupService instead.',
  },
  {
    pattern: /from\s+['"][^'"]*services\/MetadataSourceService['"]/,
    message:
      'Direct MetadataSourceService import in component. Use the useMetadataSearch hook instead.',
  },
];

for (const file of componentFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  for (const rule of forbiddenComponentImports) {
    if (rule.pattern.test(content)) {
      errors.push(`${rule.message} (${file})`);
    }
  }
  if (/sqlite/i.test(content)) {
    errors.push(
      `Stale SQLite reference in ${file}. Bookshelf Beaver uses versioned JSON Backups per ADR-0004.`,
    );
  }
  const hexMatch = content.match(/#[0-9a-fA-F]{3,8}\b/);
  if (hexMatch) {
    errors.push(
      `Raw hex color "${hexMatch[0]}" in ${file}. Use theme CSS variables from src/styles/themes.css.`,
    );
  }
}

const forbiddenUiGlobals = [
  {
    pattern: /\blocalStorage\b/,
    message: 'Direct localStorage access in UI. Use SettingsService instead.',
  },
  {
    pattern: /\bindexedDB\b/,
    message: 'Direct indexedDB access in UI. Use CollectionService or BackupService instead.',
  },
  {
    pattern: /\bfetch\s*\(/,
    message: 'Direct fetch() call in UI. Route network calls through src/services/.',
  },
];

for (const file of uiFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  for (const rule of forbiddenUiGlobals) {
    if (rule.pattern.test(content)) {
      errors.push(`${rule.message} (${file})`);
    }
  }
}

// 4. Keep README.md in sync with package.json scripts and .env.example variables
const readmeContent = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
for (const scriptName of Object.keys(pkg.scripts ?? {})) {
  const needle = `npm run ${scriptName}`;
  const altNeedle = scriptName === 'test' ? 'npm test' : needle;
  if (!readmeContent.includes(needle) && !readmeContent.includes(altNeedle)) {
    errors.push(
      `Script "${scriptName}" from package.json is not documented in README.md.`,
    );
  }
}

const envExample = readFileSync(path.join(ROOT, '.env.example'), 'utf8');
for (const line of envExample.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const match = trimmed.match(/^(VITE_[A-Z0-9_]+)=/);
  if (match && !readmeContent.includes(match[1])) {
    errors.push(
      `Environment variable "${match[1]}" from .env.example is not documented in README.md.`,
    );
  }
}

// 5. Flag undefined static className="..." tokens in src/ against src/styles/*.css
const stylesDir = path.join(ROOT, 'src', 'styles');
const definedClasses = new Set();
for (const entry of readdirSync(stylesDir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
  const css = readFileSync(path.join(stylesDir, entry.name), 'utf8');
  for (const match of css.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
    definedClasses.add(match[1]);
  }
}
for (const file of srcFiles) {
  const content = readFileSync(path.join(ROOT, file), 'utf8');
  for (const match of content.matchAll(/className="([^"]+)"/g)) {
    for (const className of match[1].split(/\s+/)) {
      if (className && !definedClasses.has(className)) {
        errors.push(
          `Undefined CSS class "${className}" in ${file}. Define it in src/styles/ or use an existing class.`,
        );
      }
    }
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
