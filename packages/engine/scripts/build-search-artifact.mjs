import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outputDirectory = process.argv[2];
if (!outputDirectory) throw new Error('Specify the output folder.');
const outDir = resolve(outputDirectory);
await mkdir(outDir, { recursive: true });
const artifactPath = resolve(outDir, 'search-engine-artifact.mjs');
const result = await build({
  metafile: true,
  entryPoints: [fileURLToPath(new URL('../src/artifact/entry.ts', import.meta.url))],
  outfile: artifactPath,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  charset: 'utf8',
});
if (
  Object.values(result.metafile.outputs).some((output) =>
    output.imports.some((item) => item.external),
  )
) {
  throw new Error('The artifact contains an external import.');
}
const bytes = await readFile(artifactPath);
const digest = createHash('sha256').update(bytes).digest('hex');
const { describeArtifact } = await import(pathToFileURL(artifactPath).href);
const { abiVersion, engineVersion } = describeArtifact();
await writeFile(
  resolve(outDir, 'search-engine-artifact.json'),
  JSON.stringify({ digest, abiVersion, engineVersion, byteSize: bytes.length }) + '\n',
);
console.log(digest);
