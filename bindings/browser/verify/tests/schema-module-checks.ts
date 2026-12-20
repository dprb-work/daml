import type * as Sdk from '/daml_browser.js';
import type { DamlError, SemanticNode } from '/daml_browser.js';
import type fixtureData from '../fixtures/native-parity.json';

export type ParityFixture = typeof fixtureData;
type DefaultOrigin = { pointer: string; resource: string };
export type ModuleResult = {
  canonicalSource: string;
  defaultOrigin: DefaultOrigin;
  recursiveCanonicalSource: string;
  recursiveDefaultOrigin: DefaultOrigin;
};

// Consumer-generated JSON Schema modules must share native semantics, not a browser validator.
export function runSchemaModuleChecks(sdk: typeof Sdk, fixture: ParityFixture, nativeResult: ModuleResult) {
  const ready = { defer() { return false; }, materialize() { return null; } };
  function fail(message: string): never { throw new Error(`schema module contract: ${message}`); }
  const schemaError = (action: () => Sdk.Schemas) => {
    try {
      const unexpected = action();
      unexpected?.free?.();
    } catch (caught) {
      const error = caught as DamlError;
      if (error.name !== 'DamlError' || error.category !== 'schema') {
        fail(`expected a schema DamlError, got ${error?.name}/${error?.category}`);
      }
      return;
    }
    fail('invalid schema modules were admitted');
  };
  const originalException = (input: string[], sentinel: unknown) => {
    let actual;
    try {
      const unexpected = sdk.Schemas.fromJsonModules(input);
      unexpected.free();
    } catch (error) {
      actual = error;
    }
    if (actual !== sentinel) fail('array access exception identity changed');
  };

  const sources = [...fixture.schemaModuleSources];
  const schemas = sdk.Schemas.fromJsonModules(sources);
  // Retained schemas must not borrow the caller's mutable array or JSON strings.
  sources[0] = '{}';
  sources.length = 0;
  const document = sdk.parse(fixture.schemaModuleSource);
  const resolution = schemas.resolve(document, fixture.schemaModuleExpected);
  try {
    const value = resolution.value();
    if (value.kind !== 'map') fail('generated object did not resolve to a map');
    const fields = new Map(value.entries.map(({ key, value }) => [key, 'value' in value ? value.value : undefined]));
    if (fields.get('label') !== 'worker' ||
        fields.get('attempts') !== '2' ||
        fields.get('limit') !== '9007199254740993') {
      fail('registered resource defaults or exact large integer were lost');
    }
    if (schemas.write(value, 80) !== nativeResult.canonicalSource) {
      fail('browser completion/canonical output differs from native JSON-module core');
    }
    const origin = resolution.origins()['/attempts'];
    if (origin?.kind !== 'default' ||
        origin.resource !== nativeResult.defaultOrigin.resource ||
        origin.pointer !== nativeResult.defaultOrigin.pointer) {
      fail('cross-module resource default provenance differs from native');
    }
    const invalid = sdk.parse('!app.GeneratedJob {\n label: "worker"\n attempts: -1\n}');
    try {
      let rejected = false;
      try {
        const unexpected = schemas.resolve(invalid, fixture.schemaModuleExpected);
        unexpected.free();
      } catch (caught) {
        const error = caught as DamlError;
        if (error.name !== 'DamlError' || error.category !== 'resolve' || error.pointer !== '/attempts') {
          fail('registered resource constraint rejection lost its input path');
        }
        rejected = true;
      }
      if (!rejected) fail('negative attempts bypassed the registered resource minimum');
    } finally {
      invalid.free();
    }
    const emptyDocument = sdk.parse('!app.RequiredContainers {}');
    const original = emptyDocument.value();
    const originalSnapshot = JSON.stringify(original);
    const expectValidationError = (input: SemanticNode, expected: string, pointer: string) => {
      let rejected = false;
      try {
        schemas.validateSemantic(input, expected);
      } catch (caught) {
        const error = caught as DamlError;
        if (error.name !== 'DamlError' || error.category !== 'resolve' || error.pointer !== pointer) {
          fail('constraint-only validation lost its category or instance pointer');
        }
        rejected = true;
      }
      if (!rejected) fail('constraint-only validation completed or ignored invalid data');
    };
    try {
      expectValidationError(original, 'app.RequiredContainers', '');
      const completed = schemas.resolveSemanticStaged(original, ready, 'app.RequiredContainers');
      try {
        const completedValue = completed.value();
        if (completedValue.kind !== 'map') fail('expected completed containers in a map');
        const completedFields = completedValue.entries.map(({ key }) => key).sort().join(',');
        if (completedFields !== 'configs,items,mode') fail('resolution should still complete containers/defaults');
        schemas.validateSemantic(completedValue, 'app.RequiredContainers');
        expectValidationError(completedValue, 'missing.Type', '');
      } finally {
        completed.free();
      }
      if (JSON.stringify(original) !== originalSnapshot) fail('validation mutated its caller input');
      const nestedDocument = sdk.parse(
        '!app.RequiredContainers {\n configs: !app.GeneratedJob {\n label: "nested"\n attempts: -1\n limit: 5\n}\n items: []\n mode: "safe"\n}',
      );
      try {
        expectValidationError(nestedDocument.value(), 'app.RequiredContainers', '/configs/attempts');
      } finally {
        nestedDocument.free();
      }
      const literal: SemanticNode = {
        kind: 'map',
        entries: [{ key: '$ref', value: { kind: 'string', value: 'literal-data-not-a-schema-reference' } }],
      };
      schemas.validateSemantic(literal, 'app.LiteralKeys');
      expectValidationError({
        ...literal, entries: [{ key: '$ref', value: { kind: 'number', value: '12' } }],
      }, 'app.LiteralKeys', '/$ref');
      // Validation does not establish source representability; resolution still enforces it.
      let sourceRejected = false;
      try {
        const unexpected = schemas.resolveSemanticStaged(literal, ready, 'app.LiteralKeys');
        unexpected.free();
      } catch (caught) {
        const error = caught as DamlError;
        if (error.name !== 'DamlError' || error.category !== 'resolve') {
          fail('literal-key source representability failure changed category');
        }
        sourceRejected = true;
      }
      if (!sourceRejected) fail('validation-only admission weakened ordinary semantic source rules');
    } finally {
      emptyDocument.free();
    }
  } finally {
    document.free();
    schemas.free();
  }
  // Resolutions remain owned after the source and registry handles are released.
  const snapshot = resolution.value();
  const attempts = snapshot.kind === 'map' && snapshot.entries.find(({ key }) => key === 'attempts')?.value;
  if (!attempts || !('value' in attempts) || attempts.value !== '2') {
    fail('resolution became invalid after freeing its schema registry');
  }
  resolution.free();

  const treeSchemas = sdk.Schemas.fromJsonModules([fixture.recursiveModule]);
  const treeDocument = sdk.parse(fixture.recursiveSource);
  let treeResolution;
  try {
    const before = treeDocument.value();
    let missingRejected = false;
    try {
      treeSchemas.validateSemantic(before, fixture.recursiveExpected);
    } catch (caught) {
      const error = caught as DamlError;
      if (error.category !== 'resolve' || error.kind !== 'SchemaViolation') {
        fail('recursive validation did not preserve missing-field rejection');
      }
      missingRejected = true;
    }
    if (!missingRejected) fail('recursive validation applied completion');
    treeResolution = treeSchemas.resolve(treeDocument, fixture.recursiveExpected);
    const completed = treeResolution.value();
    treeSchemas.validateSemantic(completed, fixture.recursiveExpected);
    if (treeSchemas.write(completed) !== nativeResult.recursiveCanonicalSource) {
      fail('recursive completion/source differs between native and browser');
    }
    if (completed.kind !== 'map') fail('expected recursive map');
    const next = completed.entries.find(({ key }) => key === 'next')!.value;
    if (next.kind !== 'map') fail('expected recursive descendant map');
    const copies = next.entries.find(({ key }) => key === 'copies')!.value;
    if (!('value' in copies) || copies.value !== '9007199254740993') fail('recursive default lost exact numeric data');
    const origin = treeResolution.origins()['/next/copies'];
    if (origin.kind !== 'default' ||
        origin.resource !== nativeResult.recursiveDefaultOrigin.resource ||
        origin.pointer !== nativeResult.recursiveDefaultOrigin.pointer) {
      fail('recursive default provenance differs between native and browser');
    }
    const child = next.entries.find(({ key }) => key === 'value')!.value;
    if (!('value' in child)) fail('expected recursive descendant value');
    child.value = '-1';
    let invalidRejected = false;
    try {
      treeSchemas.validateSemantic(completed, fixture.recursiveExpected);
    } catch (caught) {
      const error = caught as DamlError;
      if (error.category !== 'resolve' || error.kind !== 'SchemaViolation' || error.pointer !== '/next/value') {
        fail('recursive descendant failure lost its category/path');
      }
      invalidRejected = true;
    }
    if (!invalidRejected) fail('recursive descendant constraint was ignored');
    if (JSON.stringify(treeDocument.value()) !== JSON.stringify(before)) {
      fail('recursive validation/resolution mutated the document');
    }
  } finally {
    treeResolution?.free();
    treeDocument.free();
    treeSchemas.free();
  }
  schemaError(() => sdk.Schemas.fromJsonModules([
    '{"types":{"app.Loop":{"schema":{"allOf":[{"$ref":"#"}]}}}}',
  ]));

  const endless = sdk.Schemas.fromJsonModules([
    '{"types":{"app.Endless":{"schema":{"type":"object","properties":{"child":{"$ref":"#"}},"required":["child"]}}}}',
  ]);
  const empty = sdk.parse('{}');
  let endlessResult;
  let bounded = false;
  try {
    try {
      endlessResult = endless.resolve(empty, 'app.Endless');
    } catch (caught) {
      const error = caught as DamlError;
      if (error.category !== 'resolve' || error.kind !== 'LimitExceeded') {
        fail('unending recursive completion trapped instead of returning its limit error');
      }
      bounded = true;
    }
  } finally {
    endlessResult?.free();
    empty.free();
    endless.free();
  }
  if (!bounded) fail('unending recursive completion invented a successful leaf');

  schemaError(() => sdk.Schemas.fromJsonModules(['{']));
  schemaError(() => sdk.Schemas.fromJsonModules([fixture.schemaModuleSources[1]]));
  schemaError(() => sdk.Schemas.fromJsonModules([
    ...fixture.schemaModuleSources, fixture.schemaModuleSources[1],
  ]));
  // @ts-expect-error Non-string module at the JavaScript boundary.
  schemaError(() => sdk.Schemas.fromJsonModules([42]));
  schemaError(() => sdk.Schemas.fromJsonModules([
    '{"types":{"app.Text":{"schema":{"const":"' + '\ud800' + '"}}}}',
  ]));
  schemaError(() => sdk.Schemas.fromJsonModules(new Array(10_001).fill('{}')));
  // Each empty module is independently valid; only aggregate source bytes exceed the cap.
  const padded = ' '.repeat(4 * 1024 * 1024) + '{}';
  schemaError(() => sdk.Schemas.fromJsonModules([padded, padded]));

  const indexSentinel = { boundary: 'module index getter' };
  const indexThrows: string[] = [];
  Object.defineProperty(indexThrows, '0', { get() { throw indexSentinel; } });
  originalException(indexThrows, indexSentinel);
  const lengthSentinel = { boundary: 'module array length getter' };
  const lengthThrows = new Proxy([], {
    get(target, key, receiver) {
      if (key === 'length') throw lengthSentinel;
      return Reflect.get(target, key, receiver);
    },
  });
  originalException(lengthThrows, lengthSentinel);
  return { schemaModuleParity: true, schemaModuleAdmissionBounds: true, structuralRecursionParity: true, recursiveCompletionBound: true };
}
