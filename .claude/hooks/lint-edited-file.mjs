// Claude Code PostToolUse hook: check the file an agent just edited and block on errors.
// Code is first rewritten by Prettier and ESLint --fix (spacing, blank lines), then checked by ESLint;
// docs/**/*.md goes through scripts/check-docs.mjs.
// Exit code 2 sends stderr back to the agent so it fixes the root cause in the same turn.
import { ESLint } from 'eslint';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import * as prettier from 'prettier';

const lintable = /\.(ts|tsx|js|mjs)$/;

const readStdin = async () => {
  let data = '';
  for await (const chunk of process.stdin) data += String(chunk);
  return data;
};

/** @returns {unknown} */
const parseInput = (raw) => {
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
};

const input = parseInput(await readStdin());
const filePath = input?.tool_input?.file_path;

if (typeof filePath !== 'string') process.exit(0);

const cwd = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const target = relative(cwd, filePath);
if (target.startsWith('..')) process.exit(0);

// Documentation: run the per-file checks of scripts/check-docs.mjs (docs/conventions/README.md).
if (/^docs[\\/].*\.md$/.test(target)) {
  process.chdir(cwd);
  const { checkFile, format } = await import('../../scripts/check-docs.mjs');
  const problems = checkFile(target, readFileSync(target, 'utf8'));
  if (problems.length === 0) process.exit(0);
  process.stderr.write(
    `check-docs found ${problems.length} problem(s) in ${target}. Fix each as its message says; the rules are in docs/conventions/.\n${format(problems)}\n`,
  );
  process.exit(2);
}

if (!lintable.test(filePath)) process.exit(0);

const eslint = new ESLint({ cwd });
if (await eslint.isPathIgnored(target)) process.exit(0);

// Order matters: ESLint fixes first, Prettier last, so Prettier has the final say on layout.
const fixer = new ESLint({ cwd, fix: true });
await ESLint.outputFixes(await fixer.lintFiles([target]));

const { ignored } = await prettier.getFileInfo(filePath, { ignorePath: `${cwd}/.prettierignore` });
if (!ignored) {
  const options = (await prettier.resolveConfig(filePath)) ?? {};
  const source = readFileSync(filePath, 'utf8');
  const formatted = await prettier.format(source, { ...options, filepath: filePath });
  if (formatted !== source) writeFileSync(filePath, formatted);
}

const results = await eslint.lintFiles([target]);
const errorCount = results.reduce((sum, result) => sum + result.errorCount, 0);
if (errorCount === 0) process.exit(0);

const formatter = await eslint.loadFormatter('stylish');
process.stderr.write(
  `ESLint found ${errorCount} error(s) in ${target}. Fix the cause the message points to; do not disable the rule.\n`,
);
process.stderr.write(await formatter.format(results));
process.exit(2);
