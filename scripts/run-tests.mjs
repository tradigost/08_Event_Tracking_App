import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function findTestFiles(dir) {
  const results = [];
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'dev-dist') continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...findTestFiles(full));
    } else if (entry.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

const files = [
  ...findTestFiles('src'),
  ...findTestFiles('server'),
].sort();

if (files.length === 0) {
  console.log('No *.test.ts files found.');
  process.exit(0);
}

const isWin = process.platform === 'win32';
const res = spawnSync(
  isWin ? 'npx.cmd' : 'npx',
  ['tsx', '--test', ...files],
  { stdio: 'inherit', shell: isWin }
);

process.exit(res.status ?? 1);
