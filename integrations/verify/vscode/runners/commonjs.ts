import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { support } from './paths.js';

// A caller-supplied TMPDIR may be inside an ES module package.
export async function commonJsScratch(prefix: string) {
  const scratch = await mkdtemp(join(tmpdir(), prefix));
  try {
    await writeFile(join(scratch, 'package.json'), '{"type":"commonjs"}\n');
    return scratch;
  } catch (error) {
    await rm(scratch, { recursive: true, force: true });
    throw error;
  }
}

// VS Code may resolve a shell PATH without Node; use the harness runtime.
export function proxyScript(proxy: string, setting: string, value: string) {
  return `#!${process.execPath}
process.env.${setting} = ${JSON.stringify(value)};
require(${JSON.stringify(join(support, proxy))});
`;
}
