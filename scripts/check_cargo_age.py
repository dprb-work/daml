#!/usr/bin/env python3
"""Refuse newly locked crates.io packages published within the 72-hour cooldown.

Stable Cargo has no native publish-age admission, so this gate reads each
version's `pubtime` from the crates.io sparse index that Cargo itself uses.
"""

import argparse
import datetime
import json
import os
import re
import subprocess
import tomllib
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COOLDOWN = datetime.timedelta(hours=72)
INDEX_URL = "https://index.crates.io"
# Cargo's spellings of crates.io; any other registry has no metadata here.
CRATES_IO_SOURCES = frozenset(
    {
        "registry+https://github.com/rust-lang/crates.io-index",
        "sparse+https://index.crates.io/",
    }
)
REGISTRY_PREFIXES = ("registry+", "sparse+")
REQUEST_TIMEOUT_SECONDS = 30
USER_AGENT = "daml-cargo-age-check (https://github.com/dprb-work/daml)"
EXCEPTION_KEYS = frozenset({"package", "version", "advisories", "reason"})


def git(*args: str) -> bytes:
    return subprocess.run(("git", *args), cwd=ROOT, capture_output=True, check=True).stdout


def lock_paths(listing: bytes) -> list[str]:
    paths = (os.fsdecode(path) for path in listing.split(b"\0") if path)
    return [path for path in paths if Path(path).name == "Cargo.lock"]


def registry_packages(lock: str) -> set[tuple[str, str]]:
    packages = set()
    for package in tomllib.loads(lock).get("package", []):
        source = package.get("source", "")
        if source in CRATES_IO_SOURCES:
            packages.add((package["name"], package["version"]))
        # Path and Git packages have no registry publication to age.
        elif source.startswith(REGISTRY_PREFIXES):
            raise ValueError(f"unadmitted registry {source} for {package['name']}")
    return packages


def current_packages() -> set[tuple[str, str]]:
    packages = set()
    for path in lock_paths(git("ls-files", "-z")):
        packages |= registry_packages((ROOT / path).read_text(encoding="utf-8"))
    return packages


def base_packages(commit: str) -> set[tuple[str, str]]:
    packages = set()
    for path in lock_paths(git("ls-tree", "-r", "-z", "--name-only", commit)):
        packages |= registry_packages(git("show", f"{commit}:{path}").decode())
    return packages


def introduced_packages(bases: list[str]) -> set[tuple[str, str]]:
    current = current_packages()
    # No comparison means manual or nightly use: check every locked package.
    if not bases:
        return current
    introduced = set()
    for base in bases:
        merge = subprocess.run(
            ("git", "merge-base", base, "HEAD"),
            cwd=ROOT,
            capture_output=True,
            check=False,
        )
        # New refs and unavailable history must not bypass the cooldown.
        if merge.returncode:
            return current
        introduced |= current - base_packages(merge.stdout.decode().strip())
    return introduced


def index_path(name: str) -> str:
    name = name.lower()
    if len(name) <= 2:
        return f"{len(name)}/{name}"
    if len(name) == 3:
        return f"3/{name[0]}/{name}"
    return f"{name[:2]}/{name[2:4]}/{name}"


def publication_times(name: str) -> dict[str, str]:
    request = urllib.request.Request(
        f"{INDEX_URL}/{index_path(name)}", headers={"User-Agent": USER_AGENT}
    )
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
        entries = [json.loads(line) for line in response.read().splitlines() if line]
    return {entry["vers"]: entry.get("pubtime", "") for entry in entries}


def inside_cooldown(stamp: str, now: datetime.datetime) -> bool:
    published = datetime.datetime.fromisoformat(stamp)
    if published.tzinfo is None:
        raise ValueError(f"publication time without a timezone: {stamp}")
    return published > now - COOLDOWN


def is_security_exception(entry: object) -> bool:
    if not isinstance(entry, dict) or set(entry) != EXCEPTION_KEYS:
        return False
    package = entry["package"]
    version = entry["version"]
    advisories = entry["advisories"]
    reason = entry["reason"]
    return (
        isinstance(package, str)
        and re.fullmatch(r"[A-Za-z0-9_-]+", package) is not None
        and isinstance(version, str)
        and re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?", version)
        is not None
        and isinstance(advisories, list)
        and bool(advisories)
        and all(isinstance(advisory, str) and advisory.strip() for advisory in advisories)
        and isinstance(reason, str)
        and bool(reason.strip())
    )


def security_exceptions() -> set[tuple[str, str]]:
    path = ROOT / "security/cargo-age-exceptions.toml"
    config = tomllib.loads(path.read_text(encoding="utf-8"))
    if set(config) != {"exception"}:
        raise ValueError(f"{path}: expected only an exception array")
    entries = config["exception"]
    if not isinstance(entries, list) or not all(is_security_exception(entry) for entry in entries):
        raise ValueError(
            f"{path}: each exception needs an exact package and version,"
            " nonempty advisory IDs and a nonblank reason"
        )
    return {(entry["package"], entry["version"]) for entry in entries}


def check(bases: list[str]) -> int:
    exceptions = security_exceptions()
    packages = introduced_packages(bases)
    if not packages:
        print("Cargo age: no newly locked crates.io packages.")
        return 0
    now = datetime.datetime.now(datetime.UTC)
    failures = []
    names = sorted({name for name, _ in packages})
    times = {name: publication_times(name) for name in names}
    for name, version in sorted(packages):
        stamp = times[name].get(version)
        if not stamp:
            failures.append(f"{name} {version}: no publication time in the index")
        elif inside_cooldown(stamp, now) and (name, version) not in exceptions:
            failures.append(f"{name} {version}: published {stamp}, inside 72 hours")
    print(f"Cargo age: checked {len(packages)} crates.io packages.")
    for failure in failures:
        print(f"Cargo age failure: {failure}")
    return 1 if failures else 0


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
        result = check(args.base)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Cargo age check failed: {error}\n")
    raise SystemExit(result)


if __name__ == "__main__":
    main()
