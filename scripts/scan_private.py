"""Refuse tailnet host names, tailnet addresses and home paths before publication."""

import argparse
import hashlib
import io
import json
import os
import subprocess
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "security" / "private-info.toml"
SCANNER_VERSION = "8.30.1"
# Hosted runners are linux x64; the digest is the release archive's published checksum.
SCANNER_ARCHIVE = (
    "https://github.com/gitleaks/gitleaks/releases/download/"
    f"v{SCANNER_VERSION}/gitleaks_{SCANNER_VERSION}_linux_x64.tar.gz"
)
SCANNER_SHA256 = "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb"
# A stalled download must fail the CI step instead of holding the runner.
DOWNLOAD_TIMEOUT_SECONDS = 60
SCAN_ARGUMENTS = (
    f"--config={CONFIG}",
    "--no-banner",
    "--no-color",
    "--redact",
    "--verbose",
    "--exit-code=1",
    # Repository-controlled suppressions must not hide a finding.
    "--ignore-gitleaks-allow",
    f"--gitleaks-ignore-path={os.devnull}",
)
REFUSAL = (
    "Private-information scan: remove tailnet host names, tailnet addresses and home paths (see docs/security.md)."
)


def gitleaks(*arguments: str, text: str | None = None) -> int:
    """Run the pinned gitleaks with the private-information rules and return its status."""
    version = subprocess.run(
        ("gitleaks", "version"),  # noqa: S607 - the pinned scanner is resolved from PATH
        capture_output=True,
        text=True,
        check=True,
    )
    if version.stdout.strip() != SCANNER_VERSION:
        msg = f"Install gitleaks {SCANNER_VERSION} before scanning"
        raise ValueError(msg)
    # Stdin scans otherwise load ROOT/.gitleaksignore despite the explicit ignore path.
    with tempfile.TemporaryDirectory(prefix="private-scan-") as directory:
        status = subprocess.run(  # noqa: S603 - fixed scanner arguments
            ("gitleaks", *arguments, *SCAN_ARGUMENTS),  # noqa: S607 - the pinned scanner is resolved from PATH
            cwd=directory,
            input=text,
            text=True,
            check=False,
        ).returncode
    if status:
        print(REFUSAL, flush=True)
    return status


def provision(destination: Path) -> None:
    """Install the pinned gitleaks binary into ``destination`` after checking its digest."""
    with urllib.request.urlopen(SCANNER_ARCHIVE, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:  # noqa: S310 - fixed HTTPS release URL
        archive = response.read()
    if hashlib.sha256(archive).hexdigest() != SCANNER_SHA256:
        msg = f"gitleaks {SCANNER_VERSION} archive digest mismatch"
        raise ValueError(msg)
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(archive)) as bundle:
        bundle.extract("gitleaks", destination, filter="data")
    (destination / "gitleaks").chmod(0o755)


def scan_commits(remote: str | None) -> int:
    """Scan outgoing patches and metadata, including additions unique to a merge."""
    revisions = ["HEAD"]
    if remote is None:
        revisions.extend(("--not", "--remotes"))
    else:
        remotes = subprocess.run(
            ("git", "remote"),  # noqa: S607 - Git from PATH
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.splitlines()
        matched_remotes = [remote] if remote in remotes else []
        if not matched_remotes:
            for name in remotes:
                # Git resolves insteadOf and pushInsteadOf; do not guess URL equivalence.
                for direction in ((), ("--push",)):
                    urls = subprocess.run(  # noqa: S603 - configured remote and fixed Git arguments
                        ("git", "remote", "get-url", "--all", *direction, name),  # noqa: S607 - Git from PATH
                        cwd=ROOT,
                        capture_output=True,
                        text=True,
                        check=True,
                    ).stdout.splitlines()
                    if remote in urls:
                        matched_remotes.append(name)
                        break
        # Unmatched destinations have no trusted tracking namespace: scan all history.
        if matched_remotes:
            revisions.append("--not")
            revisions.extend(f"--remotes={name}" for name in matched_remotes)
    # gitleaks loads ignores from its source directory, so use Git's directory.
    git_dir = subprocess.run(
        ("git", "rev-parse", "--absolute-git-dir"),  # noqa: S607 - Git from PATH
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    metadata = subprocess.run(  # noqa: S603 - revisions contain fixed HEAD and a configured remote namespace
        ("git", "log", "--cc", "--format=%B", "--name-only", *revisions),  # noqa: S607 - Git from PATH
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    status = gitleaks("git", f"--log-opts={' '.join(revisions)}", git_dir)
    return status or gitleaks("stdin", text=metadata + merge_additions(revisions))


def merge_additions(revisions: list[str]) -> str:
    """Extract merge lines absent from every parent, not already-published parent content."""
    patch = subprocess.run(  # noqa: S603 - same admitted revision selection as the ordinary patch scan
        ("git", "log", "--merges", "--cc", "-U0", "-p", "--format=", *revisions),  # noqa: S607 - Git from PATH
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    additions = []
    parents = 0
    for line in patch.splitlines():
        if line.startswith("diff "):
            parents = 0
        elif line.startswith("@@@"):
            # Combined hunk headers have one more @ than the number of parents.
            parents = len(line) - len(line.lstrip("@")) - 1
        elif parents and line.startswith("+" * parents):
            additions.append(line[parents:])
    return "\n".join(additions) + "\n"


def main() -> None:
    """Scan outgoing commits or pull request text, or provision the scanner for CI."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commits_parser = commands.add_parser("commits", help="Scan outgoing commits, their messages and file names")
    commits_parser.add_argument("--remote", help="Push destination; exclude only its tracking refs")
    commands.add_parser("pull-request", help="Scan the title and body of the GITHUB_EVENT_PATH pull request")
    provision_parser = commands.add_parser("provision", help="Install the pinned scanner (CI only)")
    provision_parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "commits":
            status = scan_commits(args.remote)
        elif args.command == "pull-request":
            pull = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))["pull_request"]
            status = gitleaks("stdin", text=f"{pull['title']}\n{pull['body'] or ''}\n")
        else:
            provision(args.destination)
            status = 0
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Private-information scan failed: {error}\n")
    raise SystemExit(status)


if __name__ == "__main__":
    main()
