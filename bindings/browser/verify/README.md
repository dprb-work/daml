# Browser SDK verifier

This isolated package drives the built static SDK in a real Chromium browser and type-checks a small consumer against the generated declarations. Use the repository's [pinned Node.js version](../../../.node-version). The verifier uses locked Playwright and TypeScript dependencies. It does not import the SDK's Cargo/package manifest or use a mock parser/compiler. The verifier serves the complete generated `dist/` tree, including `snippets/` helper modules imported by `daml_browser.js`, plus its own verification modules. It allows the static preload, then blocks and reports every subsequent browser request.

First [build the SDK from source](../README.md#build-from-source) to generate the
adjacent `dist/` tree, including `daml_browser.d.ts` and
`daml_browser_bg.wasm.d.ts`. Both checks require these real declarations.
`npm run typecheck` checks the SDK consumer. `npm run verify` compiles the
TypeScript suites in `tests/` to `.generated/tests/` before launching Chromium.

From the repository root, produce the canonical source through the explicit native probe using the shared fixture, then install the pinned local development dependencies and run the browser scenario:

```sh
mkdir -p .scratch/tmp
cargo run --manifest-path bindings/browser/Cargo.toml --example native-parity -- bindings/browser/verify/fixtures/native-parity.json > .scratch/native-parity.json
socket_tmp=$(mktemp -d /tmp/daml-browser.XXXXXX)
trap 'rm -rf "$socket_tmp"' EXIT
cd bindings/browser/verify
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --ignore-scripts
npm run typecheck
TMPDIR="$socket_tmp" CHROMIUM_PATH=/path/to/chromium npm run verify -- --dist=../dist --native-result=../../../.scratch/native-parity.json
```

The browser compares tagged and tagless `Schemas.write` output against the actual Rust probe (using expected-root resolution), checks tagless defaults and invalid-value rejection, and verifies that a default `self.Base` tag rebases to the visible alias `app.Base` and survives export/re-admission with the same value and the `app.Base` assertion rather than a same-shaped root `self.Base`. Explicit parsed tags intentionally do not carry native binding metadata. It also checks exact lossless wire values and native default provenance. `CHROMIUM_PATH` must identify an already-installed Chromium executable; `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` avoids fetching a browser during dependency installation.

For a visible inspection session, use the same short `socket_tmp` directory and run `TMPDIR="$socket_tmp" CHROMIUM_PATH=/path/to/chromium npm run verify -- --dist=../dist --native-result=../../../.scratch/native-parity.json --headed --hold --cdp-port=9222`. This leaves Chromium open until Ctrl-C and enables a loopback CDP port for an authorized browser client. It does not publish or expose the local static server beyond loopback.
