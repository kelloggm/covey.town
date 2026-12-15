# AI-assistance disclaimer: Developed with OpenAI Codex assistance.
"""Test deployment order and failure handling without connecting to EC2.

Written with OpenAI Codex assistance. External commands are replaced with fixtures.
"""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


DEPLOY_SCRIPT = Path(__file__).with_name("deploy-ec2.sh")
COMMAND_FIXTURE = r'''#!/usr/bin/env python3
import os
from pathlib import Path
import sys

command = Path(sys.argv[0]).name
arguments = sys.argv[1:]
scenario = os.environ["DEPLOY_TEST_SCENARIO"]
with open(os.environ["DEPLOY_TEST_LOG"], "a") as log:
    log.write(command + " " + " ".join(arguments) + "\n")

if command == "node":
    print("v18.20.8" if scenario == "wrong-node" else "v18.18.2")
if command == "git":
    if arguments == ["rev-parse", "origin/main"]:
        print(("b" if scenario == "superseded" else "a") * 40)
    elif arguments == ["rev-parse", "HEAD"]:
        print(("b" if scenario == "wrong-head" else "a") * 40)
    elif arguments[0] == "diff" and (scenario == "dirty" or (scenario == "staged" and "--cached" in arguments)):
        sys.exit(1)
    elif arguments[0] == "merge" and scenario == "diverged":
        sys.exit(1)
if command == "npm":
    assert sys.stdin.read() == "", "npm must not consume the SSH script"
    if arguments == ["run", "build"] and scenario == "build-failure":
        sys.exit(1)
if command == "curl" and scenario == "health-failure":
    sys.exit(1)
'''


class DeploymentTests(unittest.TestCase):
    def test_deployment_scenarios(self):
        scenarios = [
            "success", "superseded", "dirty", "diverged", "wrong-node",
            "build-failure", "health-failure", "wrong-head", "staged",
        ]
        for scenario in scenarios:
            with self.subTest(scenario=scenario), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                app = root / "app"
                (app / "townService").mkdir(parents=True)
                (app / "frontend").mkdir()
                (app / ".nvmrc").write_text("18.18.2\n")
                node_bin = root / ".nvm/versions/node/v18.18.2/bin"
                pm2_bin = root / ".nvm/versions/node/v18.20.8/bin"
                node_bin.mkdir(parents=True)
                pm2_bin.mkdir(parents=True)
                for command in ["node", "npm", "git", "curl", "sleep"]:
                    fixture = node_bin / command
                    fixture.write_text(COMMAND_FIXTURE)
                    fixture.chmod(0o755)
                fixture = pm2_bin / "pm2"
                fixture.write_text(COMMAND_FIXTURE)
                fixture.chmod(0o755)
                log = root / "calls"
                environment = dict(
                    os.environ, HOME=str(root),
                    DEPLOY_TEST_SCENARIO=scenario, DEPLOY_TEST_LOG=str(log),
                )
                result = subprocess.run(
                    ["bash", "-s", "--", "a" * 40, str(app)],
                    input=DEPLOY_SCRIPT.read_text(), env=environment,
                    capture_output=True, text=True, timeout=15,
                )
                calls = log.read_text() if log.exists() else ""
                self.assertEqual(result.returncode == 0, scenario in ["success", "superseded"], result.stderr + result.stdout + calls)
                if scenario in ["superseded", "dirty", "diverged", "wrong-node", "wrong-head", "staged"]:
                    self.assertNotIn("pm2 stop", calls)
                    self.assertNotIn("npm ci", calls)
                if scenario == "build-failure":
                    self.assertIn("pm2 stop covey-backend", calls)
                    self.assertNotIn("pm2 restart", calls)
                if scenario == "health-failure":
                    self.assertIn("pm2 restart", calls)
                    self.assertNotIn("pm2 save", calls)
                if scenario == "success":
                    self.assertEqual(calls.count("npm run prestart"), 2)
                    self.assertEqual(calls.count("npm run build"), 2)
                    self.assertEqual(calls.count("pm2 restart"), 2)
                    self.assertLess(calls.index("npm run build"), calls.index("pm2 restart"))
                    self.assertIn("--interpreter " + str(node_bin / "node"), calls)
                    self.assertIn("pm2 save", calls)
                    self.assertIn("git rev-parse origin/main", calls)
                    self.assertIn("git switch main", calls)
                    self.assertIn("git merge --ff-only " + "a" * 40, calls)
                    self.assertNotIn("deployed_branch", calls)
                    self.assertNotIn("ec2-deployment", calls)

    def test_invalid_commit_is_rejected(self):
        result = subprocess.run(
            ["bash", "-s", "--", "invalid;command", "/tmp"],
            input=DEPLOY_SCRIPT.read_text(), capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Usage:", result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
