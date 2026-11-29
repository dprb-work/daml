#!/usr/bin/env python3
"""Exercise routed local admission using isolated Git repositories."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class LocalGateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.environment = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        for relative in ("scripts/ci-plan.py", "scripts/check-changes", "scripts/check-tier", "scripts/scan_dependencies.py", "scripts/check_cargo_age.py", "tests/ci_plan_test.py", ".github/workflows/check.yml"):
            target = self.root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / relative, target)
        (self.root / "tests/ci_plan_test.py").write_text("raise SystemExit(0)\n")
        self.git("init", "-b", "main")
        self.git("config", "user.email", "gate@example.invalid")
        self.git("config", "user.name", "Gate test")
        self.git("config", "core.hooksPath", str(self.root / "empty-hooks"))
        (self.root / "README.md").write_text("baseline\n")
        self.git("add", ".")
        self.git("commit", "-m", "baseline")
        self.git("remote", "add", "origin", str(self.root))
        self.git("checkout", "-b", "candidate")

    def git(self, *args: str) -> str:
        return subprocess.check_output(["git", *args], cwd=self.root, env=self.environment, stderr=subprocess.DEVNULL, text=True).strip()

    def gate(self, *args: str, incoming: str = "") -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["python3", "scripts/check-changes", *args], cwd=self.root,
            input=incoming, capture_output=True, text=True, env=self.environment,
        )

    def prepare_recording_gate(self) -> Path:
        log = Path(self.temporary.name).parent / f"{Path(self.temporary.name).name}-checks.log"
        self.addCleanup(lambda: log.unlink(missing_ok=True))
        self.environment["CI_CHECK_LOG"] = str(log)
        runner = self.root / "scripts/check-tier"
        runner.write_text(
            "#!/bin/sh\nprintf '%s\\n' \"$1\" >> \"$CI_CHECK_LOG\"\nexit 0\n"
        )
        runner.chmod(0o755)
        (self.root / "tests/ci_plan_test.py").write_text("raise SystemExit(0)\n")
        self.git("add", "scripts/check-tier", "tests/ci_plan_test.py")
        self.git("commit", "--amend", "--no-edit")
        self.git("branch", "-f", "main", "HEAD")
        return log

    def commit_path(self, relative: str) -> None:
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("candidate\n")
        self.git("add", relative)
        self.git("commit", "-m", f"add {relative}")

    def test_unknown_path_runs_the_complete_local_source_gate(self) -> None:
        log = self.prepare_recording_gate()
        self.commit_path("unmapped/input.bin")
        result = self.gate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            log.read_text().splitlines(),
            ["admission", "docs", "core", "dependencies", "fuzz", "editors"],
        )

    def test_ordinary_source_path_runs_only_core_after_admission(self) -> None:
        log = self.prepare_recording_gate()
        self.commit_path("src/lib.rs")
        result = self.gate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(log.read_text().splitlines(), ["admission", "core"])

    def test_dirty_checkout_refuses_before_checks(self) -> None:
        (self.root / "README.md").write_text("uncommitted\n")
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("clean checkout", result.stderr)

    def test_noncurrent_outgoing_tip_is_not_silently_ignored(self) -> None:
        result = self.gate("pre-push", incoming=f"refs/heads/other {'f' * 40} refs/heads/other {'0' * 40}\n")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("outgoing tip", result.stderr)

    def test_no_bypass_argument_is_admitted(self) -> None:
        result = self.gate("--no-verify")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("usage:", result.stderr)

    def test_documentation_route_still_rejects_whitespace_defects(self) -> None:
        (self.root / "README.md").write_text("bad whitespace \n")
        self.git("add", "README.md")
        self.git("commit", "-m", "docs")
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("trailing whitespace", result.stdout)

    def test_selected_failure_stops_full_source_and_prevents_success(self) -> None:
        runner = self.root / "scripts/check-tier"
        runner.write_text("#!/bin/sh\ncase \"$1\" in\ncore) exit 9;;\nfuzz) touch unexpected-fuzz-effect;;\nesac\n")
        self.git("add", "scripts/check-tier")
        self.git("commit", "-m", "failing core fixture")
        result = self.gate("full")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("exit status 9", result.stderr)
        self.assertFalse((self.root / "unexpected-fuzz-effect").exists())

    def test_editor_verification_only_cleans_artifacts_it_created(self) -> None:
        vscode = self.root / "integrations/vscode"
        vscode.mkdir(parents=True)
        (self.root / "integrations/verify").mkdir()
        tools = self.root / "fake-tools"
        tools.mkdir()
        scripts = {
            "node": "#!/bin/sh\nprintf 'test-1.vsix\\n'\n",
            "cargo": "#!/bin/sh\nif [ \"$1\" = metadata ]; then printf '{\"target_directory\":\"/tmp/test-target\"}\\n'; fi\n",
            "npm": """#!/bin/sh
if [ "$1 $2" = "run package" ]; then
  [ ! -e test-1.vsix ] && [ ! -e test-1.vsix.sha256 ] || exit 7
  printf 'verification-owned' > test-1.vsix
  printf 'checksum' > test-1.vsix.sha256
fi
if [ "$1 $2" = "run test:vscode" ]; then exit "${FAIL_EDITOR:-0}"; fi
""",
        }
        for name, content in scripts.items():
            path = tools / name
            path.write_text(content)
            path.chmod(0o755)
        environment = {**self.environment, "PATH": f"{tools}:{os.environ['PATH']}"}
        environment.pop("GITHUB_OUTPUT", None)
        result = subprocess.run(["./scripts/check-tier", "editors"], cwd=self.root, env=environment)
        self.assertEqual(result.returncode, 0)
        self.assertFalse((vscode / "test-1.vsix").exists())
        self.assertFalse((vscode / "test-1.vsix.sha256").exists())
        failed = subprocess.run(
            ["./scripts/check-tier", "editors"], cwd=self.root,
            env={**environment, "FAIL_EDITOR": "9"},
        )
        self.assertEqual(failed.returncode, 9)
        self.assertFalse((vscode / "test-1.vsix").exists())
        (vscode / "test-1.vsix").write_text("pre-existing candidate")
        refused = subprocess.run(["./scripts/check-tier", "editors"], cwd=self.root, env=environment)
        self.assertEqual(refused.returncode, 7)
        self.assertEqual((vscode / "test-1.vsix").read_text(), "pre-existing candidate")
        (vscode / "test-1.vsix").unlink()
        hosted = subprocess.run(
            ["./scripts/check-tier", "editors"], cwd=self.root,
            env={**environment, "GITHUB_OUTPUT": str(self.root / "step-output")},
        )
        self.assertEqual(hosted.returncode, 0)
        self.assertTrue((vscode / "test-1.vsix").exists())
        self.assertTrue((vscode / "test-1.vsix.sha256").exists())


if __name__ == "__main__":
    unittest.main()
