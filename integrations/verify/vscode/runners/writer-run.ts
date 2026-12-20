import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { commonJsScratch } from './commonjs.js';
import { join } from 'node:path';
import { extension, suites } from './paths.js';
import { createRequire } from 'node:module';
import type * as esbuild from '../../../vscode/node_modules/esbuild/lib/main.js';

const dependencyRequire = createRequire(join(extension, 'package.json'));
const { build }: typeof esbuild = dependencyRequire('esbuild');
const scratch = await commonJsScratch('daml-writer-lifecycle-');
try {
  const compiled = join(scratch, 'session-writer.js');
  // Compile the actual production owner. Before this new owner exists, a
  // missing-module setup failure is not behavioral red.
  await build({
    entryPoints: [join(extension, 'src/session-writer.ts')],
    outfile: compiled, bundle: true, platform: 'node', format: 'cjs',
    // Share the installed dependency instances with the protocol test peer;
    // bundling duplicate ResponseError classes would create a false boundary.
    plugins: [{
      name: 'installed-dependency-boundaries',
      setup(builder) {
        builder.onResolve({ filter: /^[^./]/ }, args => ({
          path: dependencyRequire.resolve(args.path), external: true,
        }));
      },
    }],
  });
  const result = spawnSync(process.execPath, ['--test', join(suites, 'writer.test.js')], {
    stdio: 'inherit', env: { ...process.env, DAML_WRITER_MODULE: compiled },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Writer lifecycle checks failed (${result.status ?? result.signal})`);
} finally { await rm(scratch, { recursive: true, force: true }); }
