# Conventions

These are the general code and style rules shared by this family of repositories. CONVENTIONS.md in project-template is the authored source; every repository carries a generated copy at docs/conventions.md with the General section plus the sections of the stacks it uses, kept in step by the template's drift check, so do not edit a copy: change CONVENTIONS.md in project-template instead. A repository's own instructions (its `AGENTS.md`) take precedence where they differ.

## General

- Use American English spelling in identifiers, comments, strings, test names and commit subjects.
- Write `cancelled` and `cancelling` with two l, the one exception, because Python's standard library spells them that way; a value another system defines (such as Temporal's `canceled`) keeps that system's spelling.
- Rename an existing public name for spelling only as a deliberate, listed change.
- Put temporary work (notes, test output) in the worktree's ignored `.scratch/`.
- Never keep durable records in `.scratch/` or use it as a tracker.
- Point test output at fixed subfolders: `.scratch/pytest` as pytest's base temporary directory, `.scratch/tmp` as `TMPDIR` for Python, Rust and Node test runs (create it before the run), and `.scratch/playwright` for Playwright output.
- Tests that need Unix sockets use a short, owned directory under /tmp, because socket paths have a length limit.
- When a test fixture must be isolated from the enclosing checkout, create it in an owned temporary directory outside any checkout.
- Put a comment on its own line above the line it explains, never trailing it.
- Write a comment only for what the code cannot show, such as a reason, an invariant it relies on, or a constraint set elsewhere.
- Only tool-required same-line markers (linter or analyzer suppressions, type-checker directives), followed by the rule ID and a short reason, stay on the line.
- When you add a suppression of a linter, analyzer or type-checker finding, put it on the reported line with the rule ID and a short reason; put it directly above that line only where the tool has no same-line form.
- Suppress a SonarQube finding only after it is declared a false positive.
- Never mark a false positive on the analysis server instead.
- When you believe a finding on working code is a false positive, do not rewrite the code to quiet it; suppress it, or report it if it must be declared first.
- One question (what a function is called, where a value comes from) has one owner, with no fallback ladder beside it.
- Route control flow through plain functions with explicit arguments, not through nested closures or a mutable record threaded through a traversal; a callback that a framework or API requires, and a closure that only captures data, are fine.
- When creating or restructuring tooling for a repository with internal layers, declare those layers in an import-boundary check that the gate runs to reject lower-layer imports of higher layers.
- Place a value with the concept that gives it meaning: module-local values stay local; a provider owns the values its consumers import; independent peers share one module named for their agreement; only a cross-cutting value with no single owner goes in a central `constants.py`; a host- or deployment-dependent value is a setting with its named default beside it.
- Name every meaningful number and keep a shared constant with the type that gives it meaning (an enum member, literal type or field default on that type; a loose upper-case constant only for a scalar with no type to belong to).
- Prefer a repository's documented replacement for a standard-library form only within the scope specified by that repository's instructions.
- Change only what the task needs.
- Propose unrequested improvements to working code separately instead of making them.
- Do not reformat or reorder code the task does not touch; propose a reorder of existing code as its own change.
- Choose the design that solves the actual problem correctly, then the smallest such design.
- A large change is right when the problem is large or the existing model is wrong and must be replaced.
- When a change grows by accumulating special cases, guards or normalization around a model you kept, stop and say the model is wrong before building more.
- When a change will be much larger than the request suggests, say why at the start of the work, not in the pull request description.
- Fix a failure with a small fix when it has its own cause, the model is right and only the instance broke; the fix adds no exception.
- Build a system (a new mechanism or structure) only when one cause recurs in new forms, so the next instance becomes impossible by construction; it replaces rather than adds, and it costs less to own (owner, monitoring, its own failure modes) than what it ends.
- From the second occurrence of a failure class on, judge whether to fix the class instead of the instance, using the bar for what earns code and the cost test for building a system.
- Before adding structure, search for the existing owner and show why it cannot carry the need.
- Reuse the existing mechanism and spelling; a new type is fine.
- A new mechanism beside an existing one (a registry, flag, ledger, cache, walker, retry loop, validator, digest or process-stop escalation; a second spelling of an existing construct; a copy of an existing mechanism), and a new parameter, flag or public surface, state in the change why the existing one cannot carry the need; without that justification it is a review finding.
- When a tool needs context-specific data or behavior, weigh a shared tool with a hook or context injection against a separate implementation.
- A surface the project's users write against (authoring arguments, configuration grammar, schemas) also needs the owner's agreement.
- Green tests and speculative reuse do not justify a layer.
- Validate incoming shape and representation once, at the owning boundary, then use admitted values directly.
- Classify a value once, at that boundary, into a closed type; nothing below it tests types again.
- A long `if` chain or inline type checks followed by `raise` signal code working around loose typing; fix the type instead.
- Recheck only invariants that mutation, staleness, authorization, concurrency or a new trust boundary can invalidate.
- A required value is not optional: no `None` default that is then refused.
- A result is one value or a named record, not a tuple with positional meaning.
- An object is complete when its one builder constructs it; nothing sets its state afterwards.
- Do not put code inside other code (a script in YAML, a program assembled in a string of another language).
- When another format needs code, put the code in its own linted file that the host file calls or imports.
- Input another language parses (YAML, JSON, SQL) lives in its own file, not in a string literal in code or tests; a case whose raw text is itself under test gets its own file without interpolation.
- Fail fast, in the earliest phase that has the information to establish the violation and before dependent effects, and report the real cause.
- Do not hide a broken contract behind a default or a redundant internal check.
- Let unexpected errors propagate with their cause. A handler recovers as its caller was promised, translates once at the owning boundary keeping the cause, or cleans up and re-raises; it never returns a success-shaped value that hides the failure, and logging alone never justifies a catch.
- Preserve cleanup, cancellation and atomicity on every failure path.
- Public errors use public exception names.
- Signal failure with an exception or an explicit result type, not a sentinel value (`None`, `False`, `{}`, `-1`, an error string) that a caller can mistake for data.
- Never retry a non-idempotent mutation whose outcome is unknown, and bound and record every retry; at an external-system edge keep an unknown outcome explicit instead of assuming success.
- Add a new exception type only where a caller handles that failure differently; otherwise use the existing type.
- Where one type covers several causes that a test or an operator must tell apart, the exception carries a reason from a closed enum.
- Message text is for people: no code or test matches it, unless it comes from a library that exposes no error type or code for that failure.
- A test names the expected failure by its type and, where present, its reason or the refused field carried as data; where neither exists yet, it pairs the refusal with an accepted control that differs in one input.
- Run each step once, in the phase that has its information, and pass its result on; do not run a step early and again later, compute a value twice and reconcile the two, or make repeats harmless with guards.
- A review finding earns code only if the failure can happen on a shipped path and its consequence is a wrong result, lost data, a security gap, a hang in normal operation or a leak of shared capacity (a process, container, unit or file that outlives its owner and keeps consuming CPU, memory, disk or a shared gate slot); record everything else as known and not built.
- The same test admits a new guard, handler, re-raise or wrapper: none for a case no shipped path has, or one an existing check already covers.
- When code relies on an implicit invariant that a test or caller would surface if broken, name the invariant in a comment at that site instead of adding a guard.
- A handler for a failure during a failure, or a re-raise for a clearer message, earns its complexity only when it prevents a serious issue, makes a failure much easier to trace, or covers one that happens often.
- Catch deep throws far up, at a boundary that can act, instead of adding a handler at each level.
- Add compatibility only for a concrete external consumer, persisted data, a migration or a rollout need, not because cleanup breaks old code.
- Use repository-owned tools, scripts and required gates.
- Tests assert behavior, its edge cases and its failure modes at a public boundary; a test that restates the implementation proves nothing.
- Write each test in the language of the code it tests, except black-box acceptance tests, browser tests and tests of YAML or shell.
- Do not use debug-only assertions for live validation unless their execution is guaranteed, because they disappear in optimized builds.
- Tooling selects files from one map, not from hand-kept lists of file names.
- When code waits for time, pass an interval setting or clock with the production default. Test timing with a controlled clock or test-scale interval, and run every timing test at production timing as well in a separate nightly job with its own time limit.
- Run the repository's own check and lint scripts rather than calling linters directly, because those scripts apply the autofixes (for example `ruff check --fix`) so autofixable findings are never rewritten by hand.
- Every new check is seen failing once for the intended reason (against missing behavior, or a deliberately broken variant when the code already works) before it counts, and the pull request's verification says how.
- Measure test coverage with branches in every project unless its `AGENTS.md` records the owner's exemption; cover about 80% of the lines and branches each push adds or changes, report the project total without a threshold, and keep coverage exclusions in the coverage configuration, each with a reason.
- Non-product code is a script of one of four kinds, named by what it affects: a dev script's effects stay in the context of the person running it, and it fails loudly for that person; a guard script decides whether work proceeds (CI selection, verify, policy and merge checks, pre-push, audits); a host script changes shared state, whoever starts it; a build script produces an artifact that ships.
- Guard, host and build scripts are tested like product code (a guard script at its entry point with one test per decision, a build script on what it produces).
- Dev scripts, including test helpers, get no tests of their own: a dev script is fixed when it fails in use, and a helper is proven by the tests that use it.
- Never put tests in any `scripts/` folder, nested ones included; put them where the repository keeps its tests.
- A failure traced to a missing test in any of these kinds reopens this classification.
- Acceptance tests live in a top-level `acceptance/` folder, outside `tests/`, and are black-box through the user's entry points (CLI, setup files, public API, UI): no internal imports, enforced by the repository's import check, and no fixtures shared with `tests/`.
- Acceptance tests run in the gated local push for now and report their duration.
- Generated files have one generator and a drift check; never hand-edit generated output unless the repository declares it source.
- Code that must find the project root walks up to the project definition file (`pyproject.toml`, `package.json`, `Cargo.toml`), never a lockfile, a fixed parent depth or `sys.path` heuristics.
- Each language has one root helper and every caller uses it.
- Production code never depends on a source checkout; it reaches its own package files through the language's resource API (for example `importlib.resources`).
- Use the package manager and lockfile the repository declares, and do not migrate between npm, Yarn, Bun and pnpm without an accepted reason.
- Adopt a new runtime, tool or dependency version only after it has been published for 72 hours, choosing the newest compatible stable version outside that window.
- Enforce the wait with repository-owned package-manager configuration where the manager supports it; never disable it globally or silently migrate unrelated projects to it.
- A security fix records the advisory and fixed version, exempts only that package and version from the wait, and verifies the dependency graph.
- Prefer fewer configuration files over many: put a tool's settings in the project manifest or an existing shared configuration file when supported. When one configuration file can express another's settings, use the smallest representation, even if that requires moving to a different file.
- A dependency pull request (automated or manual) merges only after the repository's full verification set (what it runs on main or nightly) has passed on that pull request's exact head, hosted or local.
- Cheap or path-routed hosted runs do not count for a dependency pull request; a repository whose hosted CI already runs the full set complies without a local run.
- Do not trigger verification workflows on `pull_request: edited`, because a newer skipped run shadows required check results.
- Keep one pull request readable in one sitting: about 500 production lines, tests not counted. Do not drop a needed check to fit a limit.
- Count pull request, small-change and bundle size thresholds in net code lines (added minus deleted, excluding comments, docstrings and blank lines). When a change under about 50 net code lines gets its own pull request, or a pull request over about 1000 changed code lines (added plus deleted) stays one pull request, state the reason in a `Size: <reason>` line in the pull request description.
- Split larger work into slices that can be reviewed on their own.
- Each slice starts from the repository's release or main branch and can merge on its own.
- Never stack a branch on an unmerged pull request; a change that truly needs another unmerged change is blocked, not stacked.
- A change under about 50 net code lines, tests included, does not get its own pull request; it rides in a bundle of up to five changes per repository.
- A minor change within the bundle cap that the owner would skim and approve (documentation wording, a rename, a spelling fix, an explanatory or analyzer-disable comment, a default value) may join a bundle.
- Each bundled change is one line in the description and can be taken out alone; a change the owner or a reviewer questions is removed rather than holding the rest.
- A bundle holds at most five changes and about 100 production lines; a change that would exceed either waits for the next bundle, and a single change above the line cap gets its own pull request.
- Gate and configuration one-liners and changes to authorization, credentials or concurrency may ride in a bundle, and that bundle is then read as sensitive.
- Only security fixes and data-loss risks keep their own pull request regardless of size.
- A change that already has its own pull request with passed CI is not re-packed into a bundle.
- Follow the repository's conventions for pull request descriptions and start each one from its `.github/pull_request_template.md` where present; `gh pr create --body-file` skips it, so copy the template into the body file instead of writing a new form or reusing blocks of older descriptions.

## Python

- A class needs a reason a reader can name (identity, polymorphism, a protocol, long-lived owned state, a framework contract, an exception, or a resource whose lifetime is the abstraction); otherwise use a function, closure, generator, comprehension, context manager, data record, dispatch table, or a `functools`, `itertools` or `contextlib` helper.
- Do not subclass `dict`, `list` or `set` to attach behavior.
- Do not hide work (locks, I/O, construction) behind `__missing__`, `__getitem__` or a property; a cache is a function plus the project's cache helper.
- Decode once into a record or tagged union, then branch on the type with one exhaustive `match`; below the decoder no `isinstance` check ends in `raise`.
- Do not pass `dict[str, Any]` between internal functions or build internal records as dict literals.
- Do not choose behavior by string comparison or string keys (`.get("kind") == "…"`, `x["key"]`); string keys belong at the decode boundary.
- A closed set of named values that code compares or branches on (a status, a state, a kind, a reason) is an enum (by default `StrEnum` or `Enum`) and code compares against its members; `Literal` is only for a small option set passed through to one consumer.
- Order every module the same way: imports (an `if TYPE_CHECKING:` block at their end); `__all__`; `logger = logging.getLogger(__name__)`; constants; type aliases; domain types; public functions; private helpers; functions top-down; `if __name__ == '__main__':` last.
- Keep module constants in one block, never scattered through the file, with units in their names (such as `_SECONDS`).
- No `__version__` in source; the version comes from package metadata.
- A module `__getattr__` only for an expensive optional import, with the reason at the line.
- No module-level mutable state (registries, dict caches) except the logger and `functools` caches on functions.
- When the project has a schema decoder, declare value constraints on the type in the form that decoder enforces and let it refuse bad values.
- Hand-write validation only for constraints not enforced by the project's types or validation machinery, such as cross-field rules.
- Name a condition with more than two `and`/`or` terms as a predicate, or let the type carry it.
- Do not import an underscore name from another module: it is that module's interface (drop the underscore), or the importing code belongs in that module.
- A package's `__init__.py` re-exports only the few names that are the package's primary entry point, each with a reason a consumer would look for it there; everything else is imported from the module that defines it.
- Only `__init__.py` files have an `__all__`, and it lists exactly those re-exports.
- `pytest.raises` names the exception type, then the test asserts the reason or the carried field, or pairs the refusal with an accepted control that differs in one input; use `match=` on message text only for a library failure that exposes no error type or code.
- For evolving state prefer a transition function such as `next_state = step(state, event)` over mutating `self` when object identity is not the abstraction.
- Put explicit pytest marks on each test instead of a module-wide `pytestmark`.
- Share fixtures through the nearest common `conftest.py` (or root `pytest_plugins`) and helpers through support modules.
- Never import from another test module or another folder's `conftest.py`, and never add `__all__` or a re-export to keep a fixture import alive.
- For inline test patches use `monkeypatch` (or the test's existing seam).
- In plain pytest an acceptance test carries the story link and a one-sentence scenario in its docstring, and own-line `# GIVEN`, `# WHEN`, `# THEN` sections in that order; an unavoidable interleaving is explained at that spot.
- Treat dataclasses, attrs classes, Pydantic models, msgspec structs, named tuples and similar typed containers as data records: keep transformations and lifecycle behavior in functions unless the type's identity or protocol owns that behavior.
- Split a guard with many conditions into one predicate function per refusal cause, grouping conditions by meaning; a guard with two conditions stays inline.
- Never catch internal `TypeError`, `AttributeError`, `NameError`, `AssertionError`, `KeyError` or `IndexError`; only the narrow parsing of untrusted input may translate one, and round-tripping an internal value is not such input.
- Ask about absence with membership, `.get` or a typed optional, not by catching an exception.
- Keep each `try` around only the operation it guards.
- Replace internal raise-then-catch control flow with an explicit result.
- A broad `except` that handles a failure sits only at a named process, task or service boundary, or in configured per-item isolation that reports or counts skipped items; a broad clause that only cleans up and re-raises is valid anywhere.
- Derive a new domain error from `Exception` or the project's error base, not from a concrete builtin such as `ValueError` (unless a builtin protocol requires it, such as `KeyError` from a mapping), and catch the domain type, so unrelated builtin failures stay visible.
- Cleanup never masks the original failure: propagate or report it while teardown gathers or cancels failed tasks and completes.
- Never swallow the current task's cancellation, shutdown or interrupt; a parent may absorb a cancelled child's `CancelledError` only when the parent is not itself cancelling (`current_task().cancelling()`).
- If cleanup is uncertain after cancellation, an explicit unknown-cleanup error may replace it only when it keeps the cancellation as its cause; never raise an ordinary replacement failure.
- Prefer explicit typed attributes and explicit runtime wiring over ambient lookup (`getattr(...)`, global registries, context-local state); use those only where the local code says why explicit wiring does not fit.
- Do not read the environment, configuration, time or random state at import time unless startup capture is the intended contract.
- Keep CPU-heavy work out of the event loop or make the blocking boundary explicit.
- When creating a worktree-local virtual environment, install the project's development and test extras immediately.
- Enforced by tools: Python repositories select at least the template's Ruff rules (B, RUF008, RUF009, RUF012, S101, PLC0415, DTZ, ASYNC, BLE001, D with the Google convention, and TID251 bans on `typing.NewType`, `typing.cast`, `typing.TypedDict` and `pytest.mark.usefixtures`). The TypedDict ban has no exception; other justified exceptions keep a suppression with their reason.

## TypeScript

- Use named `function` declarations for top-level operations and exported APIs, and `const` arrow functions for callbacks, handlers, predicates and other function values.
- Type untrusted input as `unknown` and narrow it by validation, because a typed parse result is only a claim until validated.
- Prefer discriminated unions for state machines, async states, parsed-or-invalid input and variant data.
- Keep a `try` around the operation it handles, not a whole event handler, and let per-event isolation at the stream boundary report the failure with its cause.
- Enforced by tools: TypeScript repositories enable at least the template's checks, as errors (TypeScript `erasableSyntaxOnly`; where the repository uses ESLint, typescript-eslint `recommendedTypeChecked`, `consistent-type-definitions`, `no-explicit-any`, `no-non-null-assertion`, `consistent-type-assertions`, `no-unsafe-type-assertion`, ESLint `no-restricted-exports` for default exports and, with React, the `react-hooks` recommended rules with `exhaustive-deps`).

## React

- Do not add `useMemo` or `useCallback` by default; use them when measurement or a clear identity or performance issue justifies the extra dependency contract.
- Components are pure render functions: never mutate, subscribe, write storage, start network calls or synchronize imperative widgets during render.
- Use controlled inputs when the app owns the value; keep uncontrolled refs for truly imperative DOM or third-party widget integration.
- Use stable keys that reflect item identity, and an array index only for a fixed list that never reorders, inserts or removes items.
- Choose state ownership by scope: local component state for local interaction, URL state for shareable navigation and filters, form state for in-progress edits, server-cache state for fetched data and invalidation, and a global store only for genuinely shared client state.
- Use effects only to synchronize React with an external system (DOM APIs, browser storage, subscriptions, timers, networking, editor instances, imperative widgets); derive render state during render instead.
- When an effect subscribes, sets a timer, starts async work or makes a reversible change to the DOM or another external system, give it a cleanup, and give its async work race handling. Account for Strict Mode's double invocation, stale closures and feedback loops.
- Query and interact in tests the way a user does (roles, labels, visible text), not through component internals.

## Frontend

- Where the project already uses Tailwind, prefer utilities over component-local CSS when the result stays readable and uses project tokens.
- Use plain CSS for shared tokens, pseudo-elements, complex selectors, structural geometry, keyframes or motion, and rules clearer as one stylesheet.
- Do not duplicate declarations across utilities and CSS.
- Prefer semantic tokens, project spacing and layout primitives, and the existing dark-mode strategy over one-off values.
- Prefer `rem` for authored lengths, especially typography, spacing and component sizing; use `px` only when fixed CSS-pixel geometry is intentional or the design system requires it.
- Add a new color only when no existing token meets a concrete semantic or contrast need, and state that need in the change.
- Do not wrap a group of controls or content in a frame unless the group is a distinct object; borders that separate regions or the cells of a table are structure, not frames.
- Build examples from the simplest realistic composition and add visible structure only when it communicates a real relationship, state or elevation.
- Prefer CSS-first motion: animate `transform` and `opacity` where practical and keep common transitions short.
- Respect `prefers-reduced-motion`, and never let motion block interaction or harm readability.
- Use semantic HTML before custom widgets.
- Preserve keyboard access, visible focus, label and error association, dialog and menu behavior, and screen-reader affordances.
- Never rely on color alone for status.
- Keep contrast sufficient in both light and dark themes.
- Design empty, loading, error, invalid-input and small-screen states as first-class behavior.
- Never lose user work on a validation error, navigation, reload or async transition; keep in-progress edits apart from committed data.
- Keep source-of-truth ownership explicit: derived UI state is computed, not stored, unless a concrete sync, caching or performance reason makes a second copy deliberate and tested.
- Treat paste, import, URL, storage, editor, drag-and-drop and network data as untrusted until parsed and validated at its boundary.
- Keep expensive parsing, validation, layout, and rendering out of hot paths when
  input size or typing frequency can make it visible.
- Keep the project's existing design system, styling approach and component library unless the task is explicit redesign work; adding a styling framework or UI library is such redesign work.

## Rust

- Start application internals with concrete types and local functions or inherent methods; use standard-trait generics at real capability boundaries, so an abstraction exists only where a second implementation does.
- Do not add a dependency-injection container or a speculative framework; runtime heterogeneity and useful type erasure justify `dyn`.
- Prefer owned retained application models and borrowed processing views. Keep
  intentionally borrowed parsers/large shared inputs borrowed or shared when
  their lifetime contract warrants it; do not add an allocation to obey a slogan.
- Start dynamic or persisted workflows with enums and checked transitions; use typestate only when a meaningful compile-time protocol guarantee earns the extra types.
- Use methods for type-owned invariants and pure functions for transformations.
- Start with one crate and private implementation modules; add packages, builders, feature flags or facades only for current construction or consumer boundaries.
- Curated library re-exports are fine; automatic prelude or re-export layers are not.
- Where no standard or project error fits, prefer `thiserror` for nontrivial typed errors and `anyhow` with lazy context for orchestration that reports rather than branches, and keep recovery categories typed even in applications.
- Do not preinstall either crate, add both to a tiny program, or replace a sound existing convention.
- Start synchronous; when async I/O concurrency is justified and the project has no runtime contract, prefer Tokio.
- Never introduce a second runtime or use async as a CPU-parallelism mechanism.
- Prefer directly awaited work before spawning.
- For open-ended work, bound queues and admit before creating tasks, and choose task tracking from required results, error observation and graceful versus forced shutdown.
- Use Cargo, stable rustfmt defaults, Clippy with the pedantic group and a short reasoned allow list, the built-in test harness and rustdoc unless the project requires otherwise; do not enable the restriction group.
- Do not add a workspace or test runner, or pick coverage thresholds, by habit.
- Track `Cargo.lock` for reproducible repository builds and use `--locked` where reproducibility is promised; a published library's lockfile does not pin its consumers, so check supported dependency ranges too.
- Enforced by tools: Rust repositories enable at least the template's individual Clippy lints (`clone_on_ref_ptr`, `unwrap_used` with tests allowed, `undocumented_unsafe_blocks`).

## UI

For repositories with a UI:

- A UI pull request shows each applicable state (hover, focus, selected, expanded, press feedback or toggle, disabled, busy, invalid), so a reviewer sees every state the change affects.
- Name inapplicable states instead of inventing them.
- Every UI change carries before and after screenshots in light and dark in the screenshots section of the pull request description; for a new screen the before shot is the screen it replaces, or its absence stated. Changes solely to Storybook structure or trimming may instead use a published Storybook of the exact PR head, linked in the PR and sent to the owner.
- Browser evidence, and Storybook examples where the repository has Storybook, cover light and dark themes, wrapped content at 390px and desktop at 1440px.
- Give every reusable component a Storybook story, and keep its variants few.
- A control styled as a button never shows underlined text, including buttons that navigate or open an external site; real text links stay links.
