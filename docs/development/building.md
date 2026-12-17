# Building and checks

Install [Rust through rustup](https://rustup.rs/). Run commands from the repository root unless a command says otherwise. DAML pins its Rust toolchain in `rust-toolchain.toml`; the pin includes rustfmt, Clippy, and standard-library sources for rust-analyzer. The pin is also the declared minimum supported Rust version. Supporting an older compiler requires testing it separately.

Core checks need Rust and [uv](https://docs.astral.sh/uv/getting-started/installation/). Full source checks also need Node.js at the exact version in `.node-version` (adopted from project-template) with npm, Xvfb, cargo-deny 0.20.2, cargo-fuzz 0.13.2, and the fuzz package's pinned nightly toolchain. CI prepares those tools before invoking the shared command. Python is not a DAML runtime dependency.
The routed gate also needs Git, Bash, and jq for planner/reporting regressions.
The push hook and admission/full-source checks also require
[gitleaks 8.30.1 and the private-information scan](../security.md).

If Cargo is not on your shell's PATH after installing Rust, load its environment:

```sh
. "$HOME/.cargo/env"
```

## Build and test

Build the library:

```sh
mkdir -p .scratch/tmp
cargo build --locked
```

Cargo uses `.scratch/tmp` for temporary files through `.cargo/config.toml`.
Create that directory before the first direct Cargo invocation in a fresh worktree.
The check, fuzz, and measurement scripts create it automatically and export
`TMPDIR` for their Rust, Python, and Node subprocesses. CI creates it before
installing Cargo tools. Build caches stay in their existing locations.
These commands do not clear unrelated `.scratch/` contents.

For direct non-socket Node checks, first create `.scratch/tmp` at the repository
root and export `TMPDIR="$PWD/.scratch/tmp"` before changing directories.
Socket-bearing VS Code/Electron and Chromium checks instead use a short, owned
`/tmp` directory and remove it on exit. The editor check script and browser CI
job set this up automatically; direct browser verification follows its
[own instructions](../../bindings/browser/verify/README.md).
The browser verifier uses Playwright's library API, not its test runner, so
there is no Playwright `outputDir` to configure.

Before pushing, run the routed local gate from a clean worktree:

```sh
./scripts/check-changes
```

The command fetches `origin/main`, checks the complete merge-base path set, and
uses the `local` route of `scripts/ci-plan.py`. Docs run whitespace and version checks;
ordinary source runs core; affected editor inputs add editor verification;
risky/shared/unknown/broad inputs and unclassifiable path sets run every source
group. Hosted ready PRs run only the cheap tier. No bypass option is provided.

Enable the tracked hook with `git config core.hooksPath .githooks`, or invoke
the normal hook explicitly with `git -c core.hooksPath=.githooks push`.
The hook uses that same command, checks outgoing tips against the clean
checkout, and rejects a changed head or dirty checkout after verification.
Push other outgoing tips from their own clean worktrees. No prior receipt
store exists here and none is introduced.

Run the full source suite explicitly:

```sh
./scripts/check-tier full
```

This runs planner/admission regressions and the same core, dependency-policy,
fuzz/sanitizer, and installed-editor/LSP groups as nightly. The editor runner
disables the Chromium sandbox on Linux hosts that restrict unprivileged user
namespaces without a root-owned setuid `chrome-sandbox` helper. Set
`DAML_VSCODE_NO_SANDBOX=1` to disable it explicitly; do not use that option for
a normal editor session. See [integration verification](../../integrations/verify/README.md#editor-source-gate-linuxxvfb).
Use `CARGO_BUILD_JOBS=2` to match hosted fuzz compilation limits.

`./scripts/check` remains the core group: library/fuzz/Syntect formatting,
portable-library build, all-feature Clippy, Rust tests/doctests, rustdoc,
Syntect consumer checks, and isolated Python build/Clippy/Ruff/tests.
Run `./scripts/check-python` for only the binding checks.

Focused Rust commands are also available:

```sh
cargo check --lib --no-default-features --locked
cargo fmt --all
cargo clippy --all-targets --all-features --locked -- -D warnings
cargo test --all-features --locked
RUSTDOCFLAGS="-D warnings" cargo doc --all-features --no-deps --locked
```

Check dependency advisories, licenses, sources, and forbidden retrieval features:

```sh
cargo install cargo-deny --version 0.20.2 --locked
cargo deny --locked check
cargo deny --all-features --locked check
```

CI runs dependency checks separately from the Rust gate. Root `deny.toml` allows the licenses used by selected dependencies and forbids validator HTTP, file, and async retrieval features; it ignores no advisories. Duplicate dependency versions remain warnings for review. The isolated fuzz package and Python binding have their own policy checks. The nonshipping [Syntect verifier](../../integrations/syntect/README.md#verify-the-supplied-artifact) has a separate locked audit with exactly two approved informational-maintenance exceptions; its lockfile also remains in the release-security scan inventory.

`Cargo.lock` is tracked, and CI uses `--locked` to prevent implicit dependency changes. A toolchain upgrade must update the pin and pass the aggregate gate. DAML's code is MIT licensed; see the root `LICENSE`.

### Local dependency vulnerability scan

Install [OSV-Scanner 2.7.1](https://github.com/google/osv-scanner/releases/tag/v2.7.1)
on `PATH`, checking the matching release checksum before execution. Its
9 November 2026 release clears the 72-hour tool cooldown.

```sh
python3 scripts/scan_dependencies.py
```

This scans all tracked `Cargo.lock`, `package-lock.json`, `pnpm-lock.yaml`,
and `uv.lock` files, including development and verifier graphs. Findings and
scanner errors fail the command. Exceptions belong only in an
`osv-scanner.toml` beside the affected lockfile, using native
`[[IgnoredVulns]]` entries with `id` and a nonempty `reason`;
optional `effectiveUntil` dates expire exceptions.
Package-wide ignores are refused. Do not treat a cooldown or an advisory scan
as protection against unknown vulnerabilities.
Configuration is not inherited or merged across directories. The two existing
Syntect verifier maintenance exceptions stay scoped to that isolated lock;
they do not exempt shipped graphs.

Each npm project uses `min-release-age=3` (days) in its own `.npmrc`;
the Python binding uses uv's `exclude-newer = "72 hours"`. Existing locked
installs remain reproducible. Stable Cargo cannot enforce its experimental
minimum-publish-age setting, so the local gate checks newly introduced registry
crate versions against crates.io publication timestamps before other checks.
New refs or missing comparison history check all current registry versions.
Metadata errors and versions younger than 72 hours fail closed; local/path/git
dependencies have no registry release date and are outside that age check.

The required [`security/cargo-age-exceptions.toml`](../../security/cargo-age-exceptions.toml)
records approved security cooldown exceptions as `[[exception]]` entries with
`package`, exact `version`, nonempty `advisories` (an array of advisory IDs), and
nonblank `reason`. The age guard validates this file before checking packages;
missing or malformed policy fails even for an empty graph. An empty policy is
`exception = []`. Entries exempt only the named package/version from the age
refusal, never other versions, publication-metadata failures, or advisory scans.
This data file makes the security exceptions below enforceable without a
blanket cooldown bypass.

Security cooldown exception: `serde_json` 1.0.157 fixes
[RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) and
[RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html).
The four Cargo graphs (root, browser binding, Python binding, and fuzz) adopt
that exact version without waiting 72 hours. Its compatibility update also
requires `jsonschema`, `jsonschema-graph`, `jsonschema-macros`,
`jsonschema-macros-core`, `jsonschema-regex`, `jsonschema-value`, and `referencing`
0.65.0, published on December 7, 2026. Earlier `jsonschema` releases through
0.64.1 call the removed `serde_json::Number::from_string_unchecked` API.
These exact 0.65.0 versions share the advisory-specific cooldown exception;
no other versions or dependencies are exempt, and neither advisory is ignored.
The required regex updates (`regex` 1.13.2, `regex-automata` 0.4.19,
`regex-syntax` 0.8.12, and `fancy-regex` 0.20.2) were published more than
72 hours before adoption.

The local push gate invokes this command on changed lockfiles or scanner
policy. The existing host daily-report run owns unconditional nightly
invocation, even on unchanged heads; the orchestrator activates that integration
separately. Hosted source checks, npm audit, cargo-deny, and the release-only
Trivy gate remain in place.

### Dependabot version updates

`.github/dependabot.yml` checks the maintained graphs weekly after a three-day
publication cooldown. Minor/patch updates and major updates have separate groups
per ecosystem. Major groups are triaged into upgrade cards, then closed rather
than merged as a routine update.

| Ecosystem | Directories |
|---|---|
| Cargo | `/`, `/bindings/browser`, `/bindings/python`, `/fuzz`, `/integrations/verify/syntect` |
| npm | `/bindings/browser`, `/bindings/browser/verify`, `/integrations/verify`, `/integrations/vscode` |
| uv | `/bindings/python` |
| GitHub Actions | `/` |

The VS Code driver has no independent lockfile and is not a separate updater
graph. Exact Cargo requirements alone are not owner holds.

The browser's `wasm-bindgen` crate stays held until its generator version and
checksum in `.github/workflows/browser-heavy.yml` and the version check in
`bindings/browser/scripts/build.mjs` move together. The `@types/vscode` ceiling
stays at 1.91.0 until the documented API baseline and `engines.vscode` move
together. Update `@vscode/vsce` by hand with its exact npm override selectors
and lockfile. Update both maturin requirements with the Python lockfile, wheel
producer and workflow install. Dependabot skips version updates for these two
packages. Run `python3 scripts/release_common.py check-version` to check the
companion pins. Other dependencies remain eligible, including exact-version pins.
Runtime/toolchain settings and scanner image pins still need coordinated maintenance.

Version PRs target the default branch, `main`, through native `dependabot/...`
branches. No release-branch override or CI exemption is configured. Before
merging a dependency PR, check out its exact head in a linked worktree and run
`./scripts/check-changes` through the normal verification gate. Dependency changes
select full source locally; the cheap hosted checks are not a substitute.
A changed head needs fresh verification. This configuration enables no
automatic merges or repository settings.

Dependabot security updates use the default branch and bypass the version-update
cooldown. The groups apply only to version updates. Security-update availability
depends on GitHub's ecosystem support and repository settings, which this change
does not alter. Keep the existing all-lockfile OSV scan, Cargo policy, npm audits,
nightly checks, and exact-candidate release-security gate.

## CI path selection

The path planner classifies changed files before installing heavier tools. See [CI path selection](ci.md) for the recorded workflow contract, path map, check groups, and platform limits. That document describes the workflow at its recorded revision; inspect current workflow files before using it as evidence of current CI behavior.
PR CI builds native executables on Ubuntu 24.04; default-branch pushes run no heavy checks. The full source suite, including fuzz and editor/LSP behavior, runs nightly and in the local push gate for risky/shared/unknown changes; ready PRs never run it hosted. Platform packaging, browser SDK qualification, and complete release security remain in the existing [exact-candidate release/platform gate](../../.github/workflows/prepare-release.yml), also reachable through the unchanged default manual `Check` dispatch.

Changes should include focused regression coverage where behavior changes and preserve the relevant API and resource limits. Run the routed gate before requesting review, or let the normal push hook run it once. Use the explicit full-source command when needed. There are no additional documentation-specific governance gates.