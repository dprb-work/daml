import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vscodeSandboxArgs } from './sandbox.mjs';

const executable = '/download/VSCode-linux-x64/code';
const restrictionPath = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
const helperPath = '/download/VSCode-linux-x64/chrome-sandbox';

function filesystemError(code) {
  return Object.assign(new Error(`Fixture filesystem failure: ${code}`), { code });
}

function host({ restriction = '1\n', uid = 1000, mode = 0o100755, restrictionError, helperError } = {}) {
  return {
    env: {},
    platform: 'linux',
    async readFile(path) {
      if (path !== restrictionPath) throw filesystemError('ENOENT');
      if (restrictionError) throw restrictionError;
      return restriction;
    },
    async stat(path) {
      if (path !== helperPath) throw filesystemError('ENOENT');
      if (helperError) throw helperError;
      return { uid, mode };
    },
  };
}

for (const platform of ['linux', 'darwin', 'win32']) {
  test(`explicit override disables sandbox on ${platform} without requiring readable Linux host facts`, async () => {
    const options = host({ restrictionError: filesystemError('EACCES'), helperError: filesystemError('EACCES') });
    options.platform = platform;
    options.env = { DAML_VSCODE_NO_SANDBOX: '1' };
    assert.deepEqual(await vscodeSandboxArgs(executable, options), ['--no-sandbox']);
  });
}

for (const override of [undefined, '', '0', 'true']) {
  test(`override ${JSON.stringify(override)} does not disable a usable sandbox`, async () => {
    const options = host({ uid: 0, mode: 0o104755 });
    options.env = override === undefined ? {} : { DAML_VSCODE_NO_SANDBOX: override };
    assert.deepEqual(await vscodeSandboxArgs(executable, options), []);
  });
}

for (const [description, uid, mode, expected] of [
  ['ordinary user-owned helper', 1000, 0o100755, ['--no-sandbox']],
  ['user-owned setuid helper', 1000, 0o104755, ['--no-sandbox']],
  ['root-owned helper without setuid', 0, 0o100755, ['--no-sandbox']],
  ['root-owned setgid-only helper', 0, 0o102755, ['--no-sandbox']],
  ['root-owned setuid helper', 0, 0o104755, []],
]) {
  test(`restricted Linux host selects sandbox arguments for ${description}`, async () => {
    assert.deepEqual(await vscodeSandboxArgs(executable, host({ uid, mode })), expected);
  });
}

for (const restriction of ['1', ' 1\n', '0\n', '10\n', '']) {
  test(`Linux restriction value ${JSON.stringify(restriction)} requires an exact trimmed 1`, async () => {
    const expected = restriction.trim() === '1' ? ['--no-sandbox'] : [];
    assert.deepEqual(await vscodeSandboxArgs(executable, host({ restriction })), expected);
  });
}

for (const platform of ['darwin', 'win32']) {
  test(`${platform} retains sandbox despite Linux restriction fixture`, async () => {
    const options = host();
    options.platform = platform;
    assert.deepEqual(await vscodeSandboxArgs(executable, options), []);
  });
}

test('missing AppArmor restriction sysctl leaves sandbox enabled', async () => {
  assert.deepEqual(await vscodeSandboxArgs(executable, host({ restrictionError: filesystemError('ENOENT') })), []);
});

test('missing helper on restricted Linux requires no-sandbox', async () => {
  assert.deepEqual(await vscodeSandboxArgs(executable, host({ helperError: filesystemError('ENOENT') })), ['--no-sandbox']);
});

for (const boundary of ['restrictionError', 'helperError']) {
  for (const code of ['EACCES', 'EIO']) {
    test(`unexpected ${boundary} ${code} is not mistaken for an unusable sandbox`, async () => {
      const failure = filesystemError(code);
      await assert.rejects(vscodeSandboxArgs(executable, host({ [boundary]: failure })), error => {
        assert.ok(error instanceof Error);
        assert.equal(error.code, code);
        assert.equal(error, failure);
        return true;
      });
    });
  }
}
