# Proposal

## Why

The user selected one complete security suite as a required stage of deliberately
initiated release pipelines, with DAML's coordinated 0.2.0 release as the pilot.
Ordinary optimized CI must not start scanners on every merge or PR.

## What Changes

- Run all configured source, dependency, secret and artifact security checks during
  explicit release preparation, before the immutable approval packet is sealed.
- Embed matching evidence in RELEASE.json schema 2 without changing the eight
  payloads or introducing another artifact into the collector's input set.
- Require that evidence in common candidate admission, reused by publisher
  preflight and post-human-approval revalidation.
- Pin real scanner engines/configuration and make failure, coverage, freshness,
  source/artifact identity and network behavior explicit.

## Capabilities

### New Capabilities

- `release-security`: complete scanner execution and matching evidence admission.

### Modified Capabilities

- None. This change extends the current delivery-pipeline implementation's
  candidate admission boundary without changing publication destinations.

## Impact

The work is isolated in `/home/jason/wt/daml/feat/release-security`, based on
32ee55dcfe4447d937e6327d4c1bec6288b0c2bb. It does not edit the live delivery agent's
worktree or frozen checks without assigned independent-owner amendments. The
existing publisher remains responsible for environment approval, immutable
preparation origin, GitHub/PyPI effects and recovery. No release is published,
provider configured or budget changed. Proven portable parts will be promoted
into project-template; no other consumers are migrated.

## Scope decision

The user approved integration and selected “DAML pilot, then template,” naming
chat 01a1bbb9-c9da-751c-97c1-eb816e295bc5 for coordination. That chat's owned work
is still in progress. Its canonical candidate/publisher contract was consulted;
direct cross-process messaging was unavailable, so a user relay was requested
before adoption into its active branch. This branch contains the independent
pilot implementation, not an integration or publication authorization receipt.
