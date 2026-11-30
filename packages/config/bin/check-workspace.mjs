#!/usr/bin/env node
// Checks the workspace dependency rules (run by `pnpm deps:check` and CI):
//
// 1. A dependency listed in the pnpm catalog must be declared as "catalog:"
//    in every package, so versions never drift apart.
// 2. A workspace package (@pharmaplex/*) must be declared as "workspace:*".
// 3. Every package is named @pharmaplex/<folder> and is private.
//
// It reads files only; it never installs or changes anything.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const workspaceFile = join(root, 'pnpm-workspace.yaml');
if (!existsSync(workspaceFile)) {
  console.error('Run from the repo root (pnpm-workspace.yaml not found).');
  process.exit(2);
}

/** Reads the top-level keys of the `catalog:` block. Enough YAML for this file. */
function catalogNames(yamlText) {
  const names = new Set();
  let inCatalog = false;
  for (const line of yamlText.split(/\r?\n/)) {
    if (/^catalog:\s*$/.test(line)) {
      inCatalog = true;
      continue;
    }
    if (inCatalog && /^\S/.test(line)) break; // next top-level key
    const m = inCatalog && line.match(/^ {2}('?)([^'#:\s][^':]*)\1:\s*\S/);
    if (m) names.add(m[2]);
  }
  return names;
}

const catalog = catalogNames(readFileSync(workspaceFile, 'utf8'));

// Paths are kept with forward slashes on every OS (Windows included), so the
// folder name is read the same way everywhere and messages look the same.
const packageFiles = [{ file: 'package.json', folder: null }];
for (const group of ['apps', 'packages']) {
  const dir = join(root, group);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).sort()) {
    if (existsSync(join(dir, name, 'package.json')))
      packageFiles.push({ file: `${group}/${name}/package.json`, folder: name });
  }
}

const problems = [];
const workspaceNames = new Set(
  packageFiles.map(({ file }) => JSON.parse(readFileSync(join(root, file), 'utf8')).name).filter(Boolean),
);

for (const { file, folder } of packageFiles) {
  const pkg = JSON.parse(readFileSync(join(root, file), 'utf8'));

  if (folder !== null) {
    if (pkg.name !== `@pharmaplex/${folder}`) problems.push(`${file}: name should be "@pharmaplex/${folder}"`);
    if (pkg.private !== true) problems.push(`${file}: must be "private": true`);
  }

  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [dep, spec] of Object.entries(pkg[field] ?? {})) {
      if (workspaceNames.has(dep)) {
        if (spec !== 'workspace:*') problems.push(`${file}: ${field}.${dep} must be "workspace:*" (found "${spec}")`);
      } else if (catalog.has(dep) && spec !== 'catalog:') {
        problems.push(`${file}: ${field}.${dep} is in the catalog, use "catalog:" (found "${spec}")`);
      }
    }
  }
}

if (problems.length) {
  console.error(`Workspace dependency check failed (${problems.length}):\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(
  `Workspace dependency check passed: ${packageFiles.length} packages, ${catalog.size} catalogued dependencies.`,
);
