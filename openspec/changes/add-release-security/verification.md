# Release security pilot — verification and handoff

Scope: add-release-security, isolated branch feat/release-security. No release
publication, live-agent worktree edits or provider/billing changes were performed.

## Observed evidence

- 32 release/admission, inventory and Docker-identity unittest cases passed.
- Real pinned Trivy detected four advisories in an intentionally old dependency
  metadata fixture and one synthetic secret; clean secret input produced none.
- Real pinned Semgrep detected all five configured positive rules. The actual
  DAML scan covered 133 source files with zero findings.
- Real pinned ClamAV accepted a clean archive and detected the harmless EICAR
  marker inside a diagnostic archive. FreshClam refreshed and tested daily28177,
  main63 and bytecode339 without granting container capabilities.
- A complete clean-suite CLI run passed all four categories. CLI verify admitted
  matching proof and rejected payload bytes changed afterward.
- The complete DAML source suite at commit
  1735ae2221131929e23ed5790d0f6c97a287cd04 executed all categories: dependencies
  returned one finding; source secrets, SAST and artifact malware checks passed.
  Exit1 correctly blocked publication rather than declaring a clean candidate.
- All nine DAML locks had complete inventory coverage, including the legitimately
  empty browser package and UV's unversioned local editable root.

The artifact used in the suite smoke was a real benign diagnostic ZIP, not all
eight shipping producer payloads. Full hosted producer-to-retention qualification
remains owned by the existing delivery work; do not treat these receipts as a
publishable DAML candidate or authorization to publish.

## Blocking advisory / follow-up

Trivy reports minimatch10.2.6 in integrations/vscode/package-lock.json affected by
CVE-2026-118764 (MEDIUM), with11.0.1 listed as fixed:
https://avd.aquasec.com/nvd/cve-2026-118764 . The live release worktree also had
10.2.6 when checked. No upgrade, ignore or exception was made. The DAML release
owner must triage/remediate with compatibility verification before a clean release.
Advisory matching alone is not a claim of runtime exploitability.

## Coordination and remaining qualification

The named live chat is01a1bbb9-c9da-751c-97c1-eb816e295bc5, “DAML: Speed up0.2.0
delivery pipeline”, owning /home/jason/wt/daml/build/release-pipeline and PR36.
Last observed live PR head was e6824e25eb54e0a74ca06366cbad2d91b9ebafb6, newer than
this pilot's32ee55d base. Direct cross-process OMP messaging was unavailable; a
user relay and adoption handoff were requested. This branch is not silently
cherry-picked into that agent's owned work.

Independent re-review approved the repaired implementation: rootful/rootless UID
selection, scoped sibling imports and schema-3 corruption probe. Resealed payload
probes now bind matching security asset records so inner checks remain meaningful.
Local real-engine execution used the existing rootless daemon. Actual rootful
hosted execution and full eight-payload qualification remain explicit evidence
gaps owned by release qualification, not claims made from the diagnostic archive.
