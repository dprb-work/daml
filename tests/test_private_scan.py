#!/usr/bin/env python3
"""Black-box private-information admission with real Git and gitleaks."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_PRIVATE_SHAPES = (
    ("tailnet-host", "acceptance-node." + "tailfixture" + ".ts." + "net"),
    ("tailnet-address", ".".join(("100", "100", "12", "34"))),
    ("linux-home", "/" + "/".join(("home", "scan-fixture", "source"))),
    ("mac-home", "/" + "/".join(("Users", "scan-fixture", "source"))),
    ("uppercase-home", "/" + "/".join(("HOME", "scan-fixture", "source"))),
)
_CLEAN_TEXT = (
    "Public example: https://example.invalid/project\n"
    "Outside the tailnet range: 100.63.255.255 and 100.128.0.1\n"
    "Generic examples: /home/runner/work and /Users/example/project\n"
)
_SECOND_CHECK_PROBE = """#!/usr/bin/env python3
import os
import sys
from pathlib import Path

Path("second-check-input").write_bytes(sys.stdin.buffer.read())
raise SystemExit(int(os.environ.get("SECOND_CHECK_EXIT", "0")))
"""


class PrivateScanTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.workspace = Path(self.temporary.name)
        self.root = self.workspace / "repo"
        self.root.mkdir()
        self.environment = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith(("GIT_", "GITLEAKS_"))
        }
        self.environment.update(
            GIT_CONFIG_NOSYSTEM="1",
            GIT_CONFIG_GLOBAL=os.devnull,
            GIT_TERMINAL_PROMPT="0",
            LC_ALL="C",
        )
        self.environment.pop("GITHUB_EVENT_PATH", None)
        self.environment.pop("SECOND_CHECK_EXIT", None)
        # Copy the shipped entry points, not an imported implementation or double.
        for directory in ("scripts", "security", ".githooks"):
            shutil.copytree(ROOT / directory, self.root / directory)
        (self.root / "scripts/check-changes").write_text(
            _SECOND_CHECK_PROBE, encoding="utf-8"
        )
        (self.root / "scripts/check-changes").chmod(0o755)
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Acceptance checks")
        self.git("config", "user.email", "checks@example.invalid")
        self.git("config", "commit.gpgsign", "false")
        self.git("config", "core.hooksPath", str(self.workspace / "empty-hooks"))
        (self.root / "README.md").write_text("Public baseline\n", encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-m", "Public baseline")
        self.baseline = self.git("rev-parse", "HEAD")
        self.destination = "https://example.invalid/acceptance.git"
        self.git("remote", "add", "origin", self.destination)
        self.git("remote", "add", "other", "https://example.invalid/other.git")
        self.git("update-ref", "refs/remotes/origin/main", self.baseline)
        self.git("update-ref", "refs/remotes/other/main", self.baseline)

    def git(self, *arguments: str) -> str:
        return subprocess.check_output(
            ["git", *arguments],
            cwd=self.root,
            env=self.environment,
            stderr=subprocess.PIPE,
            text=True,
        ).strip()

    def run_cli(self, *arguments: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-B", "scripts/scan_private.py", *arguments],
            cwd=self.root,
            env=self.environment,
            input="",
            capture_output=True,
            text=True,
        )

    def assert_clean(self, result: subprocess.CompletedProcess[str]) -> None:
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def assert_refused(self, result: subprocess.CompletedProcess[str], value: str) -> None:
        self.assertNotEqual(result.returncode, 0, "Private publication was accepted")
        self.assertNotIn(value, result.stdout + result.stderr, "Finding was not redacted")

    def commit_file(
        self, text: str, *, name: str = "candidate.txt", message: str = "Public change"
    ) -> str:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        self.git("add", "--", name)
        self.git("commit", "-m", message)
        return self.git("rev-parse", "HEAD")

    def start_case(self, name: str) -> None:
        self.git("checkout", "-b", name, self.baseline)

    def run_hook(self, destination: str = "origin") -> subprocess.CompletedProcess[str]:
        tip = self.git("rev-parse", "HEAD")
        self.push_input = (
            f"refs/heads/main {tip} refs/heads/main {self.baseline}\n"
            f"refs/heads/extra {tip} refs/heads/extra {'0' * 40}\n"
        )
        return subprocess.run(
            ["sh", ".githooks/pre-push", destination, self.destination],
            cwd=self.root,
            env=self.environment,
            input=self.push_input,
            capture_output=True,
            text=True,
        )

    def write_event(self, title: str, body: str) -> None:
        event = self.workspace / "event.json"
        event.write_text(
            json.dumps({"pull_request": {"title": title, "body": body}}),
            encoding="utf-8",
        )
        self.environment["GITHUB_EVENT_PATH"] = str(event)

    def test_clean_commits_accept_public_text_and_generic_example_paths(self) -> None:
        self.commit_file(_CLEAN_TEXT)
        for destination in (None, "origin", self.destination):
            with self.subTest(destination=destination):
                arguments = () if destination is None else ("--remote", destination)
                self.assert_clean(self.run_cli("commits", *arguments))

    def test_outgoing_added_text_refuses_each_private_shape(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        for label, value in _PRIVATE_SHAPES:
            with self.subTest(shape=label):
                self.start_case(label)
                self.commit_file(f"Private fixture: {value}\n")
                self.assert_refused(self.run_cli("commits"), value)

    def test_commit_message_is_scanned_even_with_clean_file_contents(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        value = _PRIVATE_SHAPES[0][1]
        self.commit_file(_CLEAN_TEXT, message=f"Document endpoint {value}")
        self.assert_refused(self.run_cli("commits"), value)

    def test_changed_filename_is_scanned_even_with_clean_file_contents(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        value = _PRIVATE_SHAPES[0][1]
        self.commit_file(_CLEAN_TEXT, name=f"notes/{value}.txt")
        self.assert_refused(self.run_cli("commits"), value)

    def test_private_history_on_another_remote_is_still_outgoing_to_destination(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        value = _PRIVATE_SHAPES[0][1]
        tip = self.commit_file(f"Endpoint: {value}\n")
        self.git("update-ref", "refs/remotes/other/main", tip)
        self.assert_clean(self.run_cli("commits"))
        for destination in ("origin", self.destination):
            with self.subTest(destination=destination):
                self.assert_refused(
                    self.run_cli("commits", "--remote", destination), value
                )

    def test_destination_published_history_does_not_reject_a_clean_update(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        tip = self.commit_file(f"Historical fixture: {_PRIVATE_SHAPES[0][1]}\n")
        self.git("update-ref", "refs/remotes/origin/main", tip)
        self.commit_file(_CLEAN_TEXT, name="public-update.txt")
        for destination in ("origin", self.destination):
            with self.subTest(destination=destination):
                self.assert_clean(self.run_cli("commits", "--remote", destination))

    def test_inline_allow_comment_cannot_suppress_private_added_text(self) -> None:
        self.assert_clean(self.run_cli("commits"))
        value = _PRIVATE_SHAPES[0][1]
        self.commit_file(f"endpoint = {value} # gitleaks:allow\n")
        self.assert_refused(self.run_cli("commits"), value)

    def test_hook_preserves_push_stdin_for_existing_second_check(self) -> None:
        self.commit_file(_CLEAN_TEXT)
        self.assert_clean(self.run_hook())
        self.assertEqual(
            (self.root / "second-check-input").read_bytes(), self.push_input.encode()
        )

    def test_hook_retains_second_check_failure(self) -> None:
        self.commit_file(_CLEAN_TEXT)
        self.environment["SECOND_CHECK_EXIT"] = "19"
        result = self.run_hook()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(
            (self.root / "second-check-input").read_bytes(), self.push_input.encode()
        )

    def test_hook_refuses_private_destination_before_second_check_has_effects(self) -> None:
        value = _PRIVATE_SHAPES[0][1]
        tip = self.commit_file(f"Endpoint: {value}\n")
        self.git("update-ref", "refs/remotes/other/main", tip)
        for destination in ("origin", self.destination):
            with self.subTest(destination=destination):
                self.assert_refused(self.run_hook(destination), value)
                self.assertFalse(
                    (self.root / "second-check-input").exists(),
                    "The second check ran before private-information admission",
                )

    def test_hook_accepts_clean_update_after_destination_published_history(self) -> None:
        self.assert_clean(self.run_cli("commits", "--remote", "origin"))
        tip = self.commit_file(f"Historical fixture: {_PRIVATE_SHAPES[0][1]}\n")
        self.git("update-ref", "refs/remotes/origin/main", tip)
        self.commit_file(_CLEAN_TEXT, name="public-update.txt")
        self.assert_clean(self.run_hook(self.destination))
        self.assertEqual(
            (self.root / "second-check-input").read_bytes(), self.push_input.encode()
        )

    def test_pull_request_accepts_public_title_and_body(self) -> None:
        self.write_event("Document public behavior", _CLEAN_TEXT)
        self.assert_clean(self.run_cli("pull-request"))

    def test_pull_request_refuses_private_shapes_in_either_title_or_body(self) -> None:
        self.write_event("Document public behavior", _CLEAN_TEXT)
        self.assert_clean(self.run_cli("pull-request"))
        for field in ("title", "body"):
            for label, value in _PRIVATE_SHAPES:
                with self.subTest(field=field, shape=label):
                    self.write_event(
                        value if field == "title" else "Document public behavior",
                        value if field == "body" else _CLEAN_TEXT,
                    )
                    self.assert_refused(self.run_cli("pull-request"), value)


if __name__ == "__main__":
    unittest.main()
