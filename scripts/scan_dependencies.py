#!/usr/bin/env python3
"""Scan tracked dependency locks with the pinned local OSV-Scanner."""

import argparse
import datetime
import os
import subprocess
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCANNER_VERSION = "2.7.1"
# OSV-Scanner reads only this file beside each lock: no parent lookup or merge.
CONFIG_NAME = "osv-scanner.toml"
# The lock names the release inventory recognizes; OSV-Scanner parses each.
LOCKFILES = frozenset(
    {
        "Cargo.lock",
        "package-lock.json",
        "yarn.lock",
        "pnpm-lock.yaml",
        "poetry.lock",
        "Pipfile.lock",
        "pylock.toml",
        "uv.lock",
    }
)
TRIGGER_NAMES = LOCKFILES | {CONFIG_NAME}
SCRIPT_PATH = "scripts/scan_dependencies.py"
EXCEPTION_KEYS = frozenset({"id", "reason", "effectiveUntil"})


def git_paths(*args: str) -> list[str]:
    result = subprocess.run(("git", *args), cwd=ROOT, capture_output=True, check=True)
    return [os.fsdecode(path) for path in result.stdout.split(b"\0") if path]


def needs_scan(bases: list[str]) -> bool:
    # No comparison means nightly/manual use: always refresh advisory evidence.
    if not bases:
        return True
    for base in bases:
        merge = subprocess.run(
            ("git", "merge-base", base, "HEAD"),
            cwd=ROOT,
            capture_output=True,
            check=False,
        )
        # New refs and unavailable history must not bypass the scanner.
        if merge.returncode:
            return True
        paths = git_paths(
            "diff",
            "--no-renames",
            "--name-only",
            "-z",
            merge.stdout.decode().strip(),
            "HEAD",
        )
        if any(
            Path(path).name in TRIGGER_NAMES or path == SCRIPT_PATH for path in paths
        ):
            return True
    return False


def is_advisory_exception(entry: object) -> bool:
    if not isinstance(entry, dict) or set(entry) - EXCEPTION_KEYS:
        return False
    advisory = entry.get("id")
    reason = entry.get("reason")
    # tomllib yields datetime.date (or its datetime subclass) for TOML dates.
    until = entry.get("effectiveUntil", datetime.date.min)
    return (
        isinstance(advisory, str)
        and bool(advisory.strip())
        and isinstance(reason, str)
        and bool(reason.strip())
        and isinstance(until, datetime.date)
    )


def admit_config(path: Path) -> None:
    config = tomllib.loads(path.read_text(encoding="utf-8"))
    # Only native advisory-ID exceptions are admitted, never package-wide ignores.
    if set(config) - {"IgnoredVulns"}:
        raise ValueError(f"{path} accepts only IgnoredVulns exceptions")
    exceptions = config.get("IgnoredVulns", [])
    if not isinstance(exceptions, list):
        raise ValueError(f"{path}: IgnoredVulns must be an array of exceptions")
    if not all(is_advisory_exception(entry) for entry in exceptions):
        raise ValueError(
            f"{path}: each exception needs an advisory id, a nonempty reason"
            " and an optional TOML date effectiveUntil"
        )


def check_scanner_version() -> None:
    version = subprocess.run(
        ("osv-scanner", "--version"),
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    if not version.stdout.startswith(f"osv-scanner version: {SCANNER_VERSION}\n"):
        raise ValueError(f"Install OSV-Scanner {SCANNER_VERSION} before scanning")


def scan(bases: list[str]) -> int:
    if not needs_scan(bases):
        print("Dependency scan: no lockfile or scanner policy changes.")
        return 0
    locks = [
        path for path in git_paths("ls-files", "-z") if Path(path).name in LOCKFILES
    ]
    if not locks:
        print("Dependency scan: no supported tracked lockfiles.")
        return 0
    # Admit exactly the files OSV-Scanner will load, tracked or not.
    configs = {(ROOT / lock).parent / CONFIG_NAME for lock in locks}
    for config in sorted(path for path in configs if path.is_file()):
        admit_config(config)
    check_scanner_version()
    print("Dependency scan: " + ", ".join(locks), flush=True)
    return subprocess.run(
        (
            "osv-scanner",
            "scan",
            "source",
            "--no-call-analysis=all",
            "--all-vulns",
            *(f"--lockfile={path}" for path in locks),
        ),
        cwd=ROOT,
        check=False,
    ).returncode


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base",
        action="append",
        default=[],
        help="Outgoing remote ref; repeat for multiple updates",
    )
    args = parser.parse_args()
    try:
        result = scan(args.base)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Dependency scan failed: {error}\n")
    raise SystemExit(result)


if __name__ == "__main__":
    main()
