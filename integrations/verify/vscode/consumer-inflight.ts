import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import vscode = require('vscode');
import type * as jsonrpc from '../../vscode/node_modules/vscode-jsonrpc/lib/node/main.js';
import type * as languageClient from '../../vscode/node_modules/vscode-languageclient/lib/node/main.js';

const rpc: typeof jsonrpc = createRequire(join(__dirname, '../../../vscode/package.json'))('vscode-jsonrpc/node');

// The consumer exercises a separately bundled copy of the real session client.
export type SessionClientConstructor = new (
  id: string, name: string, serverOptions: languageClient.ServerOptions, clientOptions: languageClient.LanguageClientOptions,
  sessionOptions: {
    isCurrent: () => boolean;
    errorHandler?: languageClient.ErrorHandler;
    onClosed: (decision: languageClient.CloseHandlerResult) => void;
    onStop: (stopping: Promise<void>) => void;
  },
) => languageClient.LanguageClient & { retire(): void; readonly restartPolicy: languageClient.ErrorHandler };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
function observed<T>(promise: PromiseLike<T>) {
  return promise.then(
    value => ({ status: 'fulfilled' as const, value }),
    (reason: vscode.CancellationError | { code: number }) => ({ status: 'rejected' as const, reason }),
  );
}
async function bounded<T>(promise: PromiseLike<T>, label: string) {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No submitted-provider observation: ${label}`)), 5000);
    });
    return await Promise.race([promise, timeout]);
  } finally { clearTimeout(timer); }
}

// Distinct from middleware suspension: this real registered provider has already
// submitted its request, and connection disposal must settle that exact caller.
export async function submittedSemanticProvider(SessionLanguageClient: SessionClientConstructor, sdk: typeof languageClient) {
  const input = new PassThrough();
  const output = new PassThrough();
  const outbound: Array<jsonrpc.Message & { method?: string }> = [];
  const workEntered = deferred<languageClient.SemanticTokensParams>();
  const workResult = deferred<languageClient.SemanticTokens>();
  const protocolExit = deferred();
  const stopping: PromiseLike<unknown>[] = [];
  const server = rpc.createMessageConnection(new rpc.StreamMessageReader(output), new rpc.StreamMessageWriter(input));
  server.onRequest('initialize', () => ({ capabilities: {
    semanticTokensProvider: { legend: { tokenTypes: ['string'], tokenModifiers: [] }, full: true },
  } }));
  server.onRequest('textDocument/semanticTokens/full', (params: languageClient.SemanticTokensParams) => {
    workEntered.resolve(params);
    return workResult.promise;
  });
  server.onRequest('shutdown', () => null);
  server.onNotification('exit', () => protocolExit.resolve());
  server.listen();
  const writer = new rpc.StreamMessageWriter(output);
  const client = new SessionLanguageClient('submitted-provider-check', 'DAML submitted provider check', () => Promise.resolve<languageClient.MessageTransports>({
    reader: new rpc.StreamMessageReader(input), writer: {
      onError: writer.onError, onClose: writer.onClose,
      write(message) { outbound.push(message); return writer.write(message); },
      end() { writer.end(); }, dispose() { writer.dispose(); },
    },
  }), { documentSelector: [{ scheme: 'untitled', language: 'plaintext' }] }, {
    isCurrent: () => true,
    errorHandler: { error: () => ({ action: sdk.ErrorAction.Continue }), closed: () => ({ action: sdk.CloseAction.DoNotRestart, handled: true }) },
    onClosed(decision) { assert.equal(decision.action, sdk.CloseAction.DoNotRestart); },
    onStop(promise) { stopping.push(observed(promise)); },
  });
  try {
    await bounded(client.start(), 'actual SessionLanguageClient startup');
    const document = await vscode.workspace.openTextDocument({ language: 'plaintext', content: '{}' });
    const method = sdk.SemanticTokensRegistrationType.type.method as typeof sdk.SemanticTokensRegistrationType.method;
    const provider = client.getFeature(method).getProvider(document)!.full!;
    const pending = observed(provider.provideDocumentSemanticTokens(document, rpc.CancellationToken.None) as Thenable<vscode.SemanticTokens>);
    const submitted = await bounded(workEntered.promise, 'semantic request received by real protocol peer');
    assert.equal(submitted.textDocument.uri, document.uri.toString());
    assert.equal(outbound.filter(message => message.method === 'textDocument/semanticTokens/full').length, 1,
      'the provider request must already be admitted on this connection');
    await bounded(client.stop(5000), 'shutdown/exit and connection disposal with unanswered semantic work');
    await bounded(protocolExit.promise, 'real peer received terminal exit');
    const outcome = await bounded(pending, 'submitted provider after connection disposal');
    assert.equal(outcome.status, 'rejected', 'disposal of submitted semantic work must not fulfill with null/default language work');
    assert.ok(outcome.reason instanceof vscode.CancellationError || [-32096, -32800].includes(outcome.reason.code),
      'the public provider must preserve cancellation or inactive-session classification');
    const shutdown = outbound.findIndex(message => message.method === 'shutdown');
    assert.deepEqual(outbound.slice(shutdown + 1).map(message => message.method), ['exit']);
  } finally {
    // The peer owns its unresolved handler until deliberately released here;
    // no forever-pending fixture promise is abandoned after the observation.
    workResult.resolve({ data: [] });
    await new Promise(resolve => setImmediate(resolve));
    await client.dispose(100).catch(() => {});
    server.dispose();
    input.destroy();
    output.destroy();
    await Promise.all(stopping);
  }
}
