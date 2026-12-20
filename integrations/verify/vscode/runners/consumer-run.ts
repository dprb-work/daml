import { rm } from 'node:fs/promises';
import { commonJsScratch } from './commonjs.js';
import { join } from 'node:path';
import { driver, extension, suites } from './paths.js';
import { createRequire } from 'node:module';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';
import type * as esbuild from '../../../vscode/node_modules/esbuild/lib/main.js';
import { vscodeSandboxArgs } from './sandbox.js';
const dependencyRequire = createRequire(join(extension, 'package.json'));
const { build }: typeof esbuild = dependencyRequire('esbuild');
const scratch = await commonJsScratch('daml-sdk-consumer-');
try {
  const compiled = join(scratch, 'session-client.js');
  await build({
    entryPoints: [join(extension, 'src/session-client.ts')], outfile: compiled,
    bundle: true, platform: 'node', format: 'cjs', external: ['vscode'],
    plugins: [{ name: 'real-installed-dependencies', setup(builder) {
      builder.onResolve({ filter: /^[^./]/ }, args => ({
        path: args.path === 'vscode' ? args.path : dependencyRequire.resolve(args.path), external: true,
      }));
    } }],
  });
  const executable = process.env.DAML_VSCODE_EXECUTABLE ?? await downloadAndUnzipVSCode('1.105.1');
  await runTests({
    vscodeExecutablePath: executable, extensionDevelopmentPath: driver,
    extensionTestsPath: join(suites, 'consumer.test.js'),
    extensionTestsEnv: { ...process.env, DAML_SESSION_CLIENT_MODULE: compiled, DAML_CONSUMER_SCRATCH: scratch },
    launchArgs: ['--user-data-dir', join(scratch, 'user'), '--extensions-dir', join(scratch, 'extensions'),
      '--disable-workspace-trust', ...await vscodeSandboxArgs(executable)],
  });
} finally { await rm(scratch, { recursive: true, force: true }); }
