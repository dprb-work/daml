import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type * as Rpc from '../../../vscode/node_modules/vscode-jsonrpc/lib/node/main.js';
import { PassThrough } from 'node:stream';
import * as fs from 'node:fs/promises';
import cp = require('node:child_process');
import type * as Sdk from '../../../vscode/node_modules/vscode-languageclient/lib/node/main.js';
import * as vscode from 'vscode';
import { observeVscode, type VscodeObserver as Observer } from '../../vscode/vscode-observer.js';
import { submittedSemanticProvider, type SessionClientConstructor } from '../../vscode/consumer-inflight.js';
const packagePath = path.join(__dirname, '../../../../vscode/package.json');
const dependencyRequire = createRequire(packagePath);
const rpc: typeof Rpc = dependencyRequire('vscode-jsonrpc/node');
function deferred<T = void>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function observed<T>(promise: PromiseLike<T>) { return promise.then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason })); }
async function bounded<T>(promise: PromiseLike<T>, label: string) {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`No consumer observation: ${label}`)), 5000); })]); }
  finally { clearTimeout(timer); }
}
function fixture(SessionLanguageClient: SessionClientConstructor, sdk: typeof Sdk, middleware: Sdk.Middleware = {}) {
  const outbound: Array<Rpc.Message & {method?: string}> = [];
  const input = new PassThrough();
  const output = new PassThrough();
  const shutdown = deferred();
  const acknowledge = deferred<null>();
  const closed = deferred<unknown>();
  const stopped = deferred();
  const stopping: PromiseLike<PromiseSettledResult<unknown>>[] = [];
  const server = rpc.createMessageConnection(new rpc.StreamMessageReader(output), new rpc.StreamMessageWriter(input));
  server.onRequest('initialize', () => ({ capabilities: {
    textDocumentSync: 1, documentFormattingProvider: true,
    semanticTokensProvider: { legend: { tokenTypes: ['string'], tokenModifiers: [] }, full: true },
  } }));
  server.onRequest('shutdown', () => { shutdown.resolve(); return acknowledge.promise; });
  server.onRequest('textDocument/semanticTokens/full', () => ({ data: [] }));
  server.onRequest('textDocument/formatting', () => []);
  server.listen();
  const stock = new rpc.StreamMessageWriter(output);
  const client = new SessionLanguageClient('consumer-check', 'DAML consumer check', () => Promise.resolve({
    reader: new rpc.StreamMessageReader(input), writer: {
      onError: stock.onError, onClose: stock.onClose,
      write(message: Rpc.Message) { outbound.push(message); return stock.write(message); },
      end() { stock.end(); }, dispose() { stock.dispose(); },
    },
  }), { documentSelector: [{ scheme: 'untitled', language: 'plaintext' }], middleware }, {
    isCurrent: () => true,
    errorHandler: { error: () => ({ action: sdk.ErrorAction.Continue }), closed: () => ({ action: sdk.CloseAction.DoNotRestart, handled: true }) },
    onClosed(decision) { closed.resolve(decision); }, onStop(promise) { stopping.push(observed(promise)); },
  });
  const subscription = client.onDidChangeState(event => { if (event.newState === sdk.State.Stopped) stopped.resolve(); });
  return { client, outbound, server, shutdown: shutdown.promise, acknowledge, closed: closed.promise, stopped: stopped.promise,
    closeUnexpectedly() { server.end(); },
    async close() { acknowledge.resolve(null); await client.dispose(100).catch(() => {}); subscription.dispose(); server.dispose(); input.destroy(); output.destroy(); await Promise.all(stopping); },
  };
}
async function suspendedProvider(SessionLanguageClient: SessionClientConstructor, sdk: typeof Sdk, kind: 'semantic' | 'format') {
  const entered = deferred();
  const resume = deferred();
  const middleware: Sdk.Middleware = kind === 'semantic' ? {
    async provideDocumentSemanticTokens(document, token, next) { entered.resolve(); await resume.promise; return next(document, token); },
  } : {
    async provideDocumentFormattingEdits(document, options, token, next) { entered.resolve(); await resume.promise; return next(document, options, token); },
  };
  const f = fixture(SessionLanguageClient, sdk, middleware);
  try {
    await bounded(f.client.start(), `${kind} client start`);
    const document = await vscode.workspace.openTextDocument({ language: 'plaintext', content: '{}' });
    const pending = kind === 'semantic'
      ? observed(f.client.getFeature(sdk.SemanticTokensRegistrationType.method).getProvider(document)!.full!
          .provideDocumentSemanticTokens(document, rpc.CancellationToken.None) as Thenable<unknown>)
      : observed(f.client.getFeature(sdk.DocumentFormattingRequest.method).getProvider(document)!
          .provideDocumentFormattingEdits(document, { tabSize: 2, insertSpaces: true }, rpc.CancellationToken.None) as Thenable<unknown>);
    await bounded(entered.promise, `${kind} registered provider middleware`);
    const stop = observed(f.client.stop(5000));
    await bounded(f.shutdown, `${kind} shutdown while connection reader remains alive`);
    resume.resolve();
    const outcome = await bounded(pending, `${kind} provider retirement outcome`);
    assert.equal(outcome.status, 'rejected', `${kind} provider retirement must not fulfill with null/default language work`);
    assert.ok(outcome.reason instanceof vscode.CancellationError || [-32096, -32800].includes(outcome.reason.code),
      'the registered provider must preserve cancellation or local inactivity');
    const method = kind === 'semantic' ? 'textDocument/semanticTokens/full' : 'textDocument/formatting';
    assert.equal(f.outbound.some(message => message.method === method), false, 'suspended provider cannot transmit after retirement');
    f.acknowledge.resolve(null);
    assert.equal((await bounded(stop, `${kind} stop completion`)).status, 'fulfilled');
  } finally { resume.resolve(); await f.close(); }
}
async function stoppedOwnedChannel(SessionLanguageClient: SessionClientConstructor, sdk: typeof Sdk, observer: Observer) {
  const f = fixture(SessionLanguageClient, sdk);
  let owned;
  try {
    await bounded(f.client.start(), 'owned-channel client startup');
    const output = f.client.outputChannel; // Force the SDK's default-owned resource.
    output.appendLine('consumer owned-channel positive probe');
    owned = observer.channels.find(entry => entry.channel.name === output.name && !entry.disposed);
    assert.ok(owned, 'the real VS Code factory must have created the SDK-owned channel');
    f.closeUnexpectedly();
    await bounded(f.stopped, 'Stopped after unexpected close');
    await bounded(f.closed, 'DoNotRestart close cleanup callback');
    await bounded(f.client.dispose(), 'terminal disposal of stopped client');
    assert.equal(owned.disposed, true, 'disposing a stopped/resource-cleared client must dispose its actual SDK-owned output channel');
  } finally { await f.close(); if (owned && !owned.disposed) owned.channel.dispose(); }
}
async function lateProcessOutput(SessionLanguageClient: SessionClientConstructor, sdk: typeof Sdk, observer: Observer) {
  const root = await fs.mkdtemp(path.join(process.env.DAML_CONSUMER_SCRATCH!, 'late-output-'));
  const control = path.join(root, 'control');
  const events = path.join(root, 'events.jsonl');
  await fs.writeFile(control, '');
  await fs.writeFile(events, '');
  const stderr = deferred();
  const exited = deferred();
  const spawn = cp.spawn;
  let child: cp.ChildProcess | undefined;
  cp.spawn = new Proxy(spawn, {
    apply(target, receiver, args) {
      const actual: cp.ChildProcess = Reflect.apply(target, receiver, args);
      if (args[2]?.env?.DAML_CONSUMER_EVENTS === events) {
        child = actual;
        actual.stderr!.on('data', (chunk: Buffer) => { if (chunk.toString().includes('DAML consumer late stderr')) stderr.resolve(); });
        actual.once('close', () => exited.resolve());
      }
      return actual;
    },
  });
  const stopping: PromiseLike<PromiseSettledResult<unknown>>[] = [];
  const client = new SessionLanguageClient('late-output-check', 'DAML late output check', {
    command: process.execPath, args: [path.join(__dirname, '../../vscode/consumer-node-probe.js')],
    options: { shell: false, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DAML_CONSUMER_PACKAGE: packagePath,
      DAML_CONSUMER_CONTROL: control, DAML_CONSUMER_EVENTS: events } },
  }, { documentSelector: [] }, {
    isCurrent: () => true,
    errorHandler: { error: () => ({ action: sdk.ErrorAction.Continue }), closed: () => ({ action: sdk.CloseAction.DoNotRestart, handled: true }) },
    onClosed() {}, onStop(promise) { stopping.push(observed(promise)); },
  });
  try {
    await bounded(client.start(), 'real Node probe startup');
    client.outputChannel.appendLine('consumer late-output positive probe');
    assert.ok(child?.pid, 'stock Node owner must create the actual probe process');
    await bounded(client.dispose(), 'real Node protocol retirement');
    const channelBoundary = observer.channels.length;
    await fs.writeFile(control, 'stderr');
    await bounded(stderr.promise, 'actual retired child stderr event');
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(observer.channels.length, channelBoundary, 'late old-process stderr must not reacquire a real VS Code output channel');
    await fs.writeFile(control, 'exit');
    await bounded(exited.promise, 'actual retired child exit');
    assert.equal(observer.channels.length, channelBoundary, 'late old-process exit must not reacquire UI ownership');
  } finally {
    await client.dispose(100).catch(() => {});
    if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await bounded(exited.promise, 'probe cleanup'); }
    cp.spawn = spawn;
    await Promise.all(stopping);
    await fs.rm(root, { recursive: true, force: true });
  }
}
export async function run() {
  // The Node entry and the common client share lib/; package.json is not exported.
  const sdkLib = path.dirname(path.dirname(dependencyRequire.resolve('vscode-languageclient/node')));
  const compiled = process.env.DAML_SESSION_CLIENT_MODULE!;
  const observer = observeVscode(filename => filename === compiled || filename?.startsWith(`${sdkLib}${path.sep}`));
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const sdk: typeof Sdk = dependencyRequire('vscode-languageclient/node');
    const { SessionLanguageClient }: { SessionLanguageClient: SessionClientConstructor } = require(compiled);
    const selected = process.env.DAML_CONSUMER_CASE;
    const cases = [
      ['semantic-provider', () => suspendedProvider(SessionLanguageClient, sdk, 'semantic')],
      ['format-provider', () => suspendedProvider(SessionLanguageClient, sdk, 'format')],
      ['owned-output', () => stoppedOwnedChannel(SessionLanguageClient, sdk, observer)],
      ['late-process-output', () => lateProcessOutput(SessionLanguageClient, sdk, observer)],
      ['semantic-inflight', () => submittedSemanticProvider(SessionLanguageClient, sdk)],
    ] as const;
    assert.ok(!selected || cases.some(([name]) => name === selected), 'Unknown SDK consumer case');
    const failures = [];
    for (const [name, check] of cases) {
      if (selected && selected !== name) continue;
      try { await check(); console.log(`PASS SDK consumer: ${name}`); }
      catch (error) { console.error(`FAIL SDK consumer: ${name}`, error); failures.push(new Error(name, { cause: error })); }
    }
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
    if (failures.length) throw new AggregateError(failures, 'Real SDK consumer regressions failed');
  } finally { process.removeListener('unhandledRejection', onUnhandled); observer.restore(); }
}
