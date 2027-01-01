# Sources and distribution boundaries

DAML's parser and resolver are native implementations. No upstream parser source
is vendored. Consumer-schema adapters are external to the library.

## YAML Test Suite fixtures

The selected inputs come from [YAML Test Suite](https://github.com/yaml/yaml-test-suite),
data release `data-2022-01-17`, commit
[`6e6c296ae9c9d2d5c4134b4b64d01b29ac19ff6f`](https://github.com/yaml/yaml-test-suite/tree/6e6c296ae9c9d2d5c4134b4b64d01b29ac19ff6f).
The matching source release is `v2022-01-17`, commit
[`45db50aecf9b1520f8258938c88f396e96f30831`](https://github.com/yaml/yaml-test-suite/tree/45db50aecf9b1520f8258938c88f396e96f30831).
Its [MIT license](https://github.com/yaml/yaml-test-suite/blob/45db50aecf9b1520f8258938c88f396e96f30831/License),
copyright 2016–2020 Ingy döt Net, is retained verbatim in
[`tests/fixtures/yaml/LICENSE`](tests/fixtures/yaml/LICENSE).

| Upstream input | Original destination | Upstream Git blob |
|---|---|---|
| `3UYS/in.yaml` | `tests/fixtures/yaml/original/3UYS.yaml` | `e47bf72314af3dc2e2fb38c9a2709919829403c0` |
| `236B/in.yaml` | `tests/fixtures/yaml/original/236B.yaml` | `254e6fc40349322c7b48d84a035293280eca3866` |
| `2EBW/in.yaml` | `tests/fixtures/yaml/original/2EBW.yaml` | `3a5b0a3fbc08cab4d54224dfcef14677bcf92bbd` |

Original inputs are unchanged. The separate `tests/fixtures/yaml/daml/` files are
manual adaptations, not an automatic YAML-to-DAML preprocessing layer:

- `3UYS.daml`: explicit braces, a spaceless key, and the original escaped-slash
  string. The decoded value is `a/b`.
- `236B.daml`: explicit braces and a quoted value, retaining invalid trailing
  input so DAML must not silently discard it.
- `2EBW.daml`: moves the punctuation payload into a quoted string value under a
  fixed key. String payloads do not depend on the key alphabet.

The originals remain available as explicit rejection/fuzz inputs. Their being
valid YAML does not imply that DAML should accept implicit maps, plain strings,
commas, directives, anchors, or YAML block-scalar syntax. Updates are deliberate;
there is no automatic upstream synchronization.

## Authored examples

The [tutorial examples](examples/tutorial/README.md) are authored for DAML's
language and API documentation. They are self-contained and have no external
application or service dependency.

## Cargo dependencies and fuzz tooling

`Cargo.lock` owns the portable library graph; `fuzz/Cargo.lock` owns the isolated
fuzz-development graph. `bindings/python/Cargo.lock` owns the optional Python
extension graph; `bindings/browser/Cargo.lock` owns the separate WASM binding
graph. `deny.toml` owns the shared dependency/license policy.

The fuzz runtime is `libfuzzer-sys` 0.4.13, declared as
`(MIT OR Apache-2.0) AND NCSA`. Its LLVM runtime has an additional NCSA obligation;
the policy exception is scoped to that crate, not a blanket new license allowance.
The sources remain Cargo dependencies rather than copied DAML source files.
`cargo-fuzz` 0.13.2 is a development tool under MIT OR Apache-2.0.

The formatter uses the Cargo dependency `pretty` 0.12.5 (MIT), pinned in the
runtime lockfiles with default features disabled. Its normal dependencies are
`arrayvec` 0.5.2, `typed-arena` 2.0.2, and `unicode-width` 0.2.2. No printer
source was copied into DAML; the formatter uses the library's document API.
See the [published manifest](https://docs.rs/crate/pretty/0.12.5/source/Cargo.toml)
and [reuse assessment](docs/development/formatter-reuse.md) for the selection and evidence.

The shared key/tag classifier directly uses pinned `unicode-general-category`
1.1.0 (Apache-2.0), already present in the validator's dependency graph. Its
published `UNICODE_VERSION` is 16.0.0; the generated L/N/M category tables are
used without copying them into DAML. There is no Unicode normalization layer.
See the [published manifest](https://docs.rs/crate/unicode-general-category/1.1.0/source/Cargo.toml)
and [category API](https://docs.rs/unicode-general-category/1.1.0/unicode_general_category/).

The optional `lsp` feature uses `lsp-server` 0.10.0 (MIT OR Apache-2.0) and
`lsp-types` 0.97.0 (MIT), pinned in the root lockfile. Their transport and protocol
DTOs remain Cargo dependencies; no upstream code is copied. The default native
library/fuzz graph does not activate these dependencies. Policy checks also
cover the all-feature graph used by the stdio executable. See their published
manifests: [lsp-server](https://docs.rs/crate/lsp-server/0.10.0/source/Cargo.toml)
and [lsp-types](https://docs.rs/crate/lsp-types/0.97.0/source/Cargo.toml).

Native and browser packaging use `scripts/cargo-notices.py` with the build-time
tool `cargo-about` 0.9.2 (MIT OR Apache-2.0) to generate dependency notices and
license texts. The shared producer derives accepted licenses from `deny.toml`;
it introduces no second policy or runtime dependency. The owned plaintext template
uses the tool's documented output schema; no generator source is copied. See the
[tool documentation](https://embarkstudios.github.io/cargo-about/) and
[published manifest](https://docs.rs/crate/cargo-about/0.9.2/source/Cargo.toml).
Native release archives carry the canonical root `LICENSE`, generated
`THIRD-PARTY-NOTICES.txt`, and this source inventory. The upstream YAML fixture
license remains separately retained at `tests/fixtures/yaml/LICENSE`.
The [installation guide](docs/distribution.md) owns user installation;
[developer distribution](docs/development/distribution.md) owns packaging and verification.

## Python boundary and packaging

The isolated extension uses [PyO3 0.30.1](https://pyo3.rs/v0.30.1/)
(MIT OR Apache-2.0), pinned in its own Cargo lockfile. No PyO3 source is copied
into DAML. Its standard OS-string conversion preserves filesystem paths; its
native exception and object APIs own Python representation.
The pin includes the fixes for
[RUSTSEC-2026-0176](https://rustsec.org/advisories/RUSTSEC-2026-0176) and
[RUSTSEC-2026-0177](https://rustsec.org/advisories/RUSTSEC-2026-0177); neither
advisory is ignored.

PyO3's build dependency `target-lexicon` uses
[`Apache-2.0 WITH LLVM-exception`](https://docs.rs/crate/target-lexicon/0.13.5/source/LICENSE).
The exception grants additional permissions for embedded compiled portions and
GPLv2 combinations. Its allowance in `deny.toml` is limited to that crate, not
the global license list.

[maturin 1.16.0](https://www.maturin.rs/) (MIT OR Apache-2.0) owns wheel/source
packaging and Rust path-dependency inclusion. It is pinned as the build backend
and a development tool, not a runtime dependency. `bindings/python/uv.lock`
owns the remaining Python tools, including Ruff and Pytest. The Python
distribution is `daml-config`; its import package remains `daml`. Python project
and Cargo metadata declare MIT.

`scripts/package-python.py` prepares candidate wheels and stages the canonical
root `LICENSE`, this inventory, generated Cargo dependency notices and build
provenance under `daml/_distribution/`. The generated staging is ignored and
removed after packaging; it is not another maintained license copy.
`scripts/cargo-notices.py` uses the Python manifest and actual target with the
same `deny.toml` policy as other distributions. Maturin remains the wheel and
`RECORD` owner. Ordinary source installations do not require generated staging.

The distribution verifier checks those payloads and exercises an installed
wheel outside the checkout. Wheels and checksums are retained as CI candidates;
no Python wheel/sdist release asset or PyPI upload is implied. Cargo crates
remain unpublished. See [wheel preparation](docs/development/distribution.md#python-wheel-candidates)
and [candidate installation](docs/python.md#install-a-candidate-wheel).

The optional Python `types` extra uses the public Pydantic API and its CoreSchema
description to derive bounded validation contracts. The current Python lockfile
records Pydantic 2.14.2, pydantic-core 2.50.2, annotated-types 0.8.0 and
typing-inspection 0.4.4 (MIT), plus typing-extensions 4.16.0 (PSF-2.0).
These packages are installed dependencies, not copied or bundled Python source.
Their installed distribution metadata and license files retain their notices.
The custom-exporter regression example uses msgspec 0.22.0 (BSD-3-Clause) as a
development dependency; DAML does not import it as a built-in adapter or depend
on a consuming application. No upstream implementation is vendored for this
integration.


## Editor integration dependencies

`integrations/vscode/package-lock.json` pins the separate editor-client graph.
The VSIX bundles `vscode-languageclient` 12.0.0 and `vscode-jsonrpc` 10.0.2
(both MIT), with their used runtime dependencies. Deliberate local lifecycle
corrections are owned by
[`integrations/vscode/patches/client-lifecycle.json`](integrations/vscode/patches/client-lifecycle.json).
The manifest records exact original/corrected source hashes and correction
payloads against the locked Microsoft packages. It does not change their licenses
or replace their original `License.txt` notices. Packaging generates
`THIRD-PARTY-NOTICES.txt` from license/notice files belonging to packages identified
by the esbuild bundle metadata and stages the canonical DAML license.
The version-derived VSIX producer also carries this inventory and `BUILD.json`
source provenance. Its checksum accompanies the original VSIX; release collection
does not unpack and rebuild it.
The language client includes Unix process-tree cleanup in its bundled
`lib/node/processes.js` code. No separate shell script ships in the VSIX.

[`prepare-client.ts`](integrations/vscode/scripts/prepare-client.ts) is the
single correction owner after `npm ci --ignore-scripts`; build and typecheck
invoke it explicitly. It accepts only the pinned versions and exact original or
corrected bytes. Unknown local edits or dependency drift stop preparation.
Derived `node_modules` files are not independent maintained copies. The
corrections cover request settlement, startup cancellation and terminal resource
ownership in the [upstream client/protocol implementation](https://github.com/microsoft/vscode-languageserver-node).
They leave the existing process launcher and termination helper in place.
Retire a correction only when a compatible released dependency passes the same
lifecycle checks, rather than relying on its version number or an upstream-main
source change. Upgrading the editor support baseline is a separate decision.

`integrations/verify/package-lock.json` pins independent development-only
`@vscode/test-electron` 3.1.0 and TextMate 9.3.2/Oniguruma 2.0.1 verification
tools. The Electron test helper requires Node 22 or newer; the editor workflow
continues to use Node 24.22.3. Its downloaded VS Code runtime remains pinned
to 1.105.1 in the verifier and is an ignored local test cache, not a redistributed
part of DAML. Native archives retain their separate Cargo graph and legal payload.

## Browser boundary and packaging

The isolated browser binding uses `wasm-bindgen` 0.2.129 and `js-sys` 0.3.106
(MIT OR Apache-2.0), pinned in its Cargo lockfile. Their generated web-target
glue and the compiled WASM are packaged together; no upstream source is copied
into maintained DAML source. See the [wasm-bindgen guide](https://wasm-bindgen.github.io/wasm-bindgen/)
and published manifests for [wasm-bindgen](https://docs.rs/crate/wasm-bindgen/0.2.129/source/Cargo.toml)
and [js-sys](https://docs.rs/crate/js-sys/0.3.106/source/Cargo.toml).

The matching `wasm-bindgen` 0.2.129 CLI is a build-time tool, not a browser
runtime dependency. The browser runtime has no npm dependencies, Python
requirement, automatic definition fetch, or authoring service dependency.
The independent verifier pins Playwright 1.64.1 (Apache-2.0) and TypeScript
7.0.2 with its platform-native `@typescript/*` packages (Apache-2.0) in
`bindings/browser/verify/package-lock.json`. These verifier tools are not
included in the browser package.

SDK tarballs carry the canonical MIT license and this inventory.
`cargo-about` 0.9.2 generates the WASM Cargo graph's notices using the same
`deny.toml` policy and plaintext template as native packaging.
`bindings/browser/scripts/package.ts` records legal-payload hashes alongside
the build source/output provenance. The [SDK guide](bindings/browser/README.md)
owns exact values, resource admission, lifecycle, build, and package contracts.
Registry publication and promotion to a versioned release are separate actions.

## Delivery tooling

Release preparation reuses the qualified native, wheel, browser and editor
producers. Its stdlib-only collector admits the original payloads, their legal
files and source provenance, then records hashes in `RELEASE.json`. See the
[release operator guide](docs/development/releases.md) for approval and publication.

The browser qualification workflow uses the official `wasm-bindgen` 0.2.129
Linux CLI archive, pinned by SHA-256
`82d12bb940e2d4e72e0d5605387fc1b8ca179044e012b620f0ce4e7440e8320e`.
This is build tooling, not an additional SDK runtime dependency.

The VSIX producer pins `@vscode/vsce` 4.1.1. Its parent-scoped npm override selects
`minimatch` 11.0.25 instead of that packager's declared `^10.2.6`, to remediate
CVE-2026-118764, [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw)
(fixed in 11.0.7), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)
(fixed in 11.0.8), [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w)
(fixed in 11.0.10), and [GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr)
(fixed in 11.0.25; also covers [GHSA-69rp-mmxg-f33g](https://github.com/advisories/GHSA-69rp-mmxg-f33g)).
The 25 December 2026 minimatch 11.0.25 release clears the 72-hour cooldown;
no age exception is needed. Release-side dependency inspection found that VSCE 4.1.0
and 4.1.1-0 still declare the affected range. This is a bounded local dependency
override, not upstream endorsement or an advisory suppression. The inspected
VSCE calls use retained named minimatch APIs through CommonJS, and the release
build uses Node 24.22.3. The language client requests `minimatch` `^11.0.9`
directly. Both resolve to 11.0.25, which supports Node 20 or 22 and later; the
regenerated lock resolves its `@isaacs/nonrecursive-glob-match` child to 1.1.13.
Real VSIX packaging, installed Electron-host behavior and a fresh complete Trivy
scan must establish compatibility and remediation before release acceptance;
the override alone is not passing evidence.

The separately approved Python upload uses
[`pypa/gh-action-pypi-publish`](https://github.com/pypa/gh-action-pypi-publish)
v1.14.3, pinned to commit
`7245906fb61fa33a13554f9d5fb856fe61758086`
([BSD-3-Clause](https://github.com/pypa/gh-action-pypi-publish/blob/v1.14.3/LICENSE.md)).
It runs only in GitHub Actions with PyPI Trusted Publishing; it is neither
vendored DAML code nor part of any distributed runtime. Configuring this workflow
does not activate a PyPI publisher or authorize an upload.

The private-information guard ports `scripts/scan_private.py` and
`security/private-info.toml` unchanged from project-template commit
[`4fc8ef93f1e4846076ae7c445e343e5d9888dd3f`](https://github.com/dprb-work/project-template/tree/4fc8ef93f1e4846076ae7c445e343e5d9888dd3f).
It invokes [gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
(MIT) as external development/CI tooling, not a distributed DAML dependency.
See [private-information scanning](docs/security.md) for scope and setup.

## Spring cron reference

Cron admission is independently authored Rust against
[Spring Framework 7.0.10 `CronExpression`](https://docs.spring.io/spring-framework/docs/7.0.10/javadoc-api/org/springframework/scheduling/support/CronExpression.html)
and the [pinned source](https://github.com/spring-projects/spring-framework/tree/v7.0.10/spring-context/src/main/java/org/springframework/scheduling/support).
No Spring implementation or test text is copied or translated into DAML.
Macro expansions and month/weekday names are expression-contract data.

The independently authored compatibility cases in
[`tests/fixtures/spring-cron.json`](tests/fixtures/spring-cron.json) record
observations from the actual `spring-context` and `spring-core` 7.0.10 artifacts.
The fixture records artifact checksums, reference runtime and reproduction
instructions. The optional
[`CronOracle.java`](tests/support/cron-reference/CronOracle.java) adapter calls
the reference parser; it is not an alternative DAML parser. Spring's artifacts
are Apache-2.0 licensed and remain external verification inputs, not bundled
runtime dependencies. JARs and a JDK are not required by DAML's normal checks or
distributed packages.

The [cron syntax contract](docs/syntax.md#cron-literals) owns supported expression
behavior and the boundary between a validated pattern and scheduler execution.

## Release security engines

Deliberate release preparation uses external scanner executables in official
container images, pinned by immutable digest in `security/policy.json`. They are
release tooling, not new dependencies bundled into DAML's native, Python, browser
or editor payloads:

- [Trivy](https://github.com/aquasecurity/trivy), Apache-2.0: known dependency
  vulnerabilities and current-snapshot secrets. Its supported lock formats include
  Cargo, uv and npm/pnpm inputs. This is not full Git-history secret coverage.
- [Semgrep CE](https://semgrep.dev/docs/licensing), LGPL-2.1 engine: runs the
  locally authored `security/semgrep.yml` rules, not fetched commercial/registry
  rules. Community single-function analysis is not paid cross-file analysis.
- [ClamAV](https://docs.clamav.net/), GPLv2: scans the admitted delivered artifacts
  with the recorded signature database. A clean result is not proof that all
  unknown malware or application vulnerabilities are absent.

Preparation obtains public tool/advisory/signature data without mounting source;
scan containers have no network access. No source/report upload, platform login
or malware-sample submission is part of the suite. `docs/development/releases.md`
owns invocation, evidence admission and separate publication authority.
