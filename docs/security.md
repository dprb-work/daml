# Private-information scanning

The pre-push hook refuses outgoing tailnet host names, tailnet addresses, and
user home paths before running the existing source gate. The `plan` job in
`Check` scans pull-request titles and bodies on its existing non-draft
pull-request events, including `ready_for_review`.
This hosted check detects text after publication; it does not prevent exposure.
Later title/body edits, issues, and comments do not trigger this check.

## Prepare and run the scanner

Install [gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
on `PATH`, verifying the release archive against its published SHA-256 checksum.
Hooks never install tools. Missing tools, wrong versions, findings, and scanner
errors fail the scan. Hosted PR checks provision the pinned Linux x64 archive
with its recorded SHA-256 before scanning.

```sh
python3 -B scripts/scan_private.py commits
```

The standalone command scans `HEAD` excluding remote-tracking history. The hook
passes `--remote` with Git's push destination, excluding only that destination's
tracking history. Configured fetch/push URLs and Git URL rewrites are resolved
by Git; unmatched destinations conservatively scan all reachable history.
The scanner does not consume the hook's incoming ref-update records.

## Rules and limits

[`security/private-info.toml`](../security/private-info.toml) matches host names
ending in `.ts.net`, addresses in `100.64.0.0/10`, and home paths under `/home/`
or `/Users/` without regard to case. The network address itself and generic
accounts `runner`, `user`, `username`, and `example` are allowed.
Narrow a false-positive rule at its owner rather than suppressing findings.

The scan covers added lines, commit messages, and changed file names, including
merge-introduced names and resolution additions absent from every parent.
Output redacts matched text. Inline `gitleaks:allow` comments and repository
`.gitleaksignore` files cannot suppress findings.

The scanner and rules are ported unchanged from project-template at
[`4fc8ef93f1e4846076ae7c445e343e5d9888dd3f`](https://github.com/dprb-work/project-template/tree/4fc8ef93f1e4846076ae7c445e343e5d9888dd3f).
DAML has no template sync; updates require an explicit port. These shape rules
are not a complete secret scan or a substitute for the
[dependency and source checks](development/building.md) or
[release-security gate](development/releases.md).
