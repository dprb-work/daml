"""Exercise dependency admission through the release CLI, without installing tools."""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VSCE = "6.2.3"
IDENTITY = "5.3.2"
MATURIN = "2.3.4"


class DependencyPinTests(unittest.TestCase):
    def test_coordinated_pins_pass(self) -> None:
        result = check_version()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "3.2.1")

    def test_stale_npm_companions_fail(self) -> None:
        for drift in (
            {"vsce_key": "6.2.2"},
            {"identity_key": "5.3.1"},
            {"manifest_vsce": "6.2.4"},
            {"installed_vsce": "6.2.4"},
        ):
            with self.subTest(**drift):
                self.assertNotEqual(check_version(**drift).returncode, 0)

    def test_maturin_drift_fails(self) -> None:
        for drift in (
            {"build": "2.3.5"},
            {"dev": "2.3.5"},
            {"producer": "2.3.5"},
            {"workflow": "2.3.5"},
            {"build": "2.3.5", "dev": "2.3.5"},
        ):
            with self.subTest(**drift):
                self.assertNotEqual(check_version(**drift).returncode, 0)


def check_version(
    *,
    manifest_vsce: str = VSCE,
    installed_vsce: str = VSCE,
    vsce_key: str = VSCE,
    identity_key: str = IDENTITY,
    build: str = MATURIN,
    dev: str = MATURIN,
    producer: str = MATURIN,
    workflow: str = MATURIN,
) -> subprocess.CompletedProcess[str]:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        scripts = root / "scripts"
        scripts.mkdir()
        for script in (ROOT / "scripts").glob("*.py"):
            if script.name != "package-python.py":
                shutil.copyfile(script, scripts / script.name)
        for directory in (root, root / "bindings/python", root / "bindings/browser"):
            directory.mkdir(parents=True, exist_ok=True)
            (directory / "Cargo.toml").write_text('[package]\nversion = "3.2.1"\n')
        (root / "bindings/browser/package.json").write_text('{"version":"3.2.1"}')

        vscode = root / "integrations/vscode"
        vscode.mkdir(parents=True)
        manifest = {
            "version": "3.2.1",
            "devDependencies": {"@vscode/vsce": manifest_vsce},
            "overrides": {
                f"@vscode/vsce@{vsce_key}": {
                    "minimatch": "12.0.1",
                    f"@azure/identity@{identity_key}": {"@azure/msal-node": "8.0.1"},
                }
            },
        }
        packages = {
            "": {"version": "3.2.1", "devDependencies": {"@vscode/vsce": VSCE}},
            "node_modules/@vscode/vsce": {
                "version": installed_vsce,
                "dependencies": {"@azure/identity": "^5.3.0", "minimatch": "^11.0.0"},
            },
            "node_modules/@azure/identity": {
                "version": IDENTITY,
                "dependencies": {"@azure/msal-node": "^7.0.0"},
            },
            "node_modules/minimatch": {"version": "12.0.1"},
            "node_modules/@azure/msal-node": {"version": "8.0.1"},
        }
        (vscode / "package.json").write_text(json.dumps(manifest))
        (vscode / "package-lock.json").write_text(
            json.dumps({"lockfileVersion": 3, "packages": packages})
        )

        (root / "bindings/python/pyproject.toml").write_text(
            f'[build-system]\nrequires = ["maturin=={build}"]\n'
            'build-backend = "maturin"\n'
            f'[dependency-groups]\ndev = ["maturin=={dev}", "pytest>=9"]\n'
        )
        (scripts / "package-python.py").write_text(
            f'MATURIN_VERSION = "maturin {producer}"\n'
        )
        workflows = root / ".github/workflows"
        workflows.mkdir(parents=True)
        (workflows / "binaries-heavy.yml").write_text(
            "jobs:\n  binaries:\n    steps:\n      - name: Install pinned Python wheel backend\n"
            f"        run: 'python -m pip install --only-binary=:all: maturin=={workflow}'\n"
        )
        return subprocess.run(
            [sys.executable, "scripts/release_common.py", "check-version"],
            cwd=root,
            capture_output=True,
            text=True,
        )
