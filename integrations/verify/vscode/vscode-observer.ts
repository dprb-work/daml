import vscode = require('vscode');

// Node does not publish a declaration for the loader intercepted by this probe.
const Module: {
  _load(request: string, parent: NodeModule | undefined, isMain: boolean): unknown;
} = require('node:module');

type Channel = {
  channel: vscode.OutputChannel;
  name: string;
  disposed: boolean;
  operations: Array<{ method: string; log?: number }>;
  operationCount: number;
};
type Watcher = { watcher: vscode.FileSystemWatcher; disposed: boolean; pattern: vscode.GlobPattern };
type PendingEvent = {
  event: vscode.ConfigurationChangeEvent;
  snapshot: vscode.WorkspaceConfiguration;
  listeners: Array<() => void>;
};

export type VscodeObserver = {
  channels: Channel[];
  watchers: Watcher[];
  logs: string[];
  reads: Array<string | undefined>;
  pendingEvents: PendingEvent[];
  beginConfigurationBatch(): void;
  flushConfigurationBatch(): void;
  restore(): void;
};

function reflection(target: object): ProxyHandler<object> {
  return {
    ownKeys() { return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor(_receiver, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      return descriptor && { ...descriptor, configurable: true };
    },
    has(_receiver, key) { return Reflect.has(target, key); },
  };
}

// Observe only selected real consumers. Every resource is created/disposed by
// VS Code; proxies bind all other methods to their original API receivers.
export function observeVscode(acceptParent: (filename: string | undefined) => boolean | undefined): VscodeObserver {
  const channels: Channel[] = [];
  const watchers: Watcher[] = [];
  const logs: string[] = [];
  const reads: Array<string | undefined> = [];
  const pendingEvents: PendingEvent[] = [];
  const load = Module._load;
  let batching = false;
  let snapshot: vscode.WorkspaceConfiguration | undefined;
  function resource(record: Channel | Watcher) {
    const target = 'channel' in record ? record.channel : record.watcher;
    function operation(method: string, log?: number) {
      if (!('channel' in record)) return;
      record.operationCount++;
      record.operations.push({ method, ...(log === undefined ? {} : { log }) });
      if (record.operations.length > 64) record.operations.shift();
    }
    return new Proxy({}, {
      ...reflection(target),
      get(_receiver, key) {
        const object = target;
        if (key === 'dispose') return () => { const result = object.dispose(); record.disposed = true; operation('dispose'); return result; };
        // The SDK delivers window/logMessage beacons through LogOutputChannel.info.
        if ('channel' in record && (key === 'append' || key === 'appendLine' || key === 'info')) return (text: string, ...args: unknown[]) => {
          const result = Reflect.apply(Reflect.get(object, key), object, [text, ...args]);
          logs.push(String(text));
          operation(key, logs.length - 1);
          return result;
        };
        if ('channel' in record && (key === 'replace' || key === 'clear' || key === 'show' || key === 'hide')) return (...args: unknown[]) => {
          const result = Reflect.apply(Reflect.get(object, key), object, args);
          if (key === 'replace') logs.push(String(args[0]));
          operation(key, key === 'replace' ? logs.length - 1 : undefined);
          return result;
        };
        const value = Reflect.get(object, key, object);
        return typeof value === 'function' ? value.bind(object) : value;
      },
    });
  }
  const window = new Proxy({}, {
    ...reflection(vscode.window),
    get(_receiver, key) {
      const target = vscode.window;
      if (key === 'createOutputChannel') return (...args: [name: string, options?: string | { log: true }]) => {
        const channel: vscode.OutputChannel = Reflect.apply(target.createOutputChannel, target, args);
        const record = { channel, disposed: false, name: args[0], operations: [{ method: 'create' }], operationCount: 1 };
        channels.push(record);
        return resource(record);
      };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const workspace = new Proxy({}, {
    ...reflection(vscode.workspace),
    get(_receiver, key) {
      const target = vscode.workspace;
      if (key === 'createFileSystemWatcher') return (...args: Parameters<typeof target.createFileSystemWatcher>) => {
        const watcher = target.createFileSystemWatcher(...args);
        const record = { watcher, disposed: false, pattern: args[0] };
        watchers.push(record);
        return resource(record);
      };
      if (key === 'getConfiguration') return (...args: Parameters<typeof target.getConfiguration>) => {
        if (snapshot && args[0] === 'definitivelyAssertedDaml') {
          reads.push(snapshot.get<string>('serverPath'));
          return snapshot;
        }
        return target.getConfiguration(...args);
      };
      if (key === 'onDidChangeConfiguration') return (...[listener, thisArg, disposables]: Parameters<typeof target.onDidChangeConfiguration>) => target.onDidChangeConfiguration(event => {
        if (batching && event.affectsConfiguration('definitivelyAssertedDaml.serverPath')) {
          let entry = pendingEvents.find(candidate => candidate.event === event);
          if (!entry) {
            entry = { event, snapshot: target.getConfiguration('definitivelyAssertedDaml'), listeners: [] };
            pendingEvents.push(entry);
          }
          entry.listeners.push(() => listener.call(thisArg, event));
        } else listener.call(thisArg, event);
      }, undefined, disposables);
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const observed = new Proxy({}, {
    ...reflection(vscode),
    get(_receiver, key) {
      const target = vscode;
      if (key === 'window') return window;
      if (key === 'workspace') return workspace;
      return Reflect.get(target, key, target);
    },
  });
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode' && acceptParent(parent?.filename)) return observed;
    return Reflect.apply(load, this, [request, parent, isMain]);
  };
  return {
    channels, watchers, logs, reads, pendingEvents,
    beginConfigurationBatch() { batching = true; },
    flushConfigurationBatch() {
      batching = false;
      try {
        // No await: these genuine callbacks run in one JavaScript delivery batch.
        for (const entry of pendingEvents) {
          snapshot = entry.snapshot;
          for (const deliver of entry.listeners) deliver();
        }
      } finally { snapshot = undefined; }
    },
    restore() { Module._load = load; },
  };
}
