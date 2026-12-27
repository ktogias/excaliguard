"""Check the GitHub workflow adapter against the release gate and suite budgets."""
import json
from pathlib import Path

import yaml

root = Path(__file__).resolve().parents[1]
contract = json.loads((root / "ci/release-contract.json").read_text())
jobs = yaml.safe_load((root / ".github/workflows/ci.yml").read_text())["jobs"]
suites = yaml.safe_load((root / ".knowledge/verification.yaml").read_text())["suites"]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


require(contract.get("schema") == "excaliguard-ci-release-contract/v1", "Invalid release contract schema")
# This adapter uses one matrix dimension with an implicit GitHub job name.
regression = jobs["regression"]
require(set(regression["strategy"]["matrix"]) == {"node"}, "Unexpected regression matrix layout")
versions = regression["strategy"]["matrix"]["node"]
expected_jobs = [jobs[name].get("name", name) for name in ("policy", "fast", "merge-candidate")]
require("name" not in regression, "Regression job names must follow the matrix naming convention")
expected_jobs += [f"regression ({version})" for version in versions]
require(sorted(expected_jobs) == sorted(contract["jobs"]), "Release gate job list drifted from CI")
require(set(jobs["merge-candidate"]["needs"]) == {"policy", "fast", "regression"},
        "Merge-candidate dependencies drifted from required release jobs")
require(contract["uploadJob"] == "regression (22)" and 22 in versions,
        "The upload job must exist and match the Node 22 tag-push artifact")
uploads = [step for step in regression["steps"] if step.get("name") == contract["uploadStep"]]
require(len(uploads) == 1, "Release gate artifact upload step drifted from CI")
upload = uploads[0]
require(upload.get("uses") == "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
        "Release artifact upload action drifted from pinned action")
require(upload.get("with", {}).get("path", "").splitlines() == ["dist/install.sh", "dist/SHA256SUMS"],
        "Release artifact upload paths drifted from verified installer and checksum")
require(upload["with"].get("if-no-files-found") == "error", "Missing release artifacts must fail the upload")
require(upload["with"]["name"] == contract["artifactPrefix"] + "${{ github.sha }}-${{ github.run_attempt }}",
        "Release artifact name drifted from CI")
require(upload["if"] == "github.event_name == 'push' && github.ref_type == 'tag' && matrix.node == 22",
        "Release artifact upload condition drifted from CI")

fast_steps = [step for step in jobs["fast"]["steps"] if step.get("run") == "./ci/verify fast"]
fast_budget = suites["fast"]["timeout_minutes"]
require(len(fast_steps) == 1 and fast_steps[0].get("timeout-minutes") == fast_budget,
        "CI timeout drifted for fast")
require(jobs["fast"]["timeout-minutes"] > fast_budget, "CI fast job leaves no setup overhead")

# Allow each declared suite its budget, plus overhead for checkout, setup and upload.
minutes = 0
for name in ("regression", "integration", "smoke", "release"):
    steps = [step for step in regression["steps"] if step.get("run") == f"./ci/verify {name}"]
    require(len(steps) == 1, f"Expected one CI step for {name}")
    budget = suites[name]["timeout_minutes"]
    require(steps[0].get("timeout-minutes") == budget, f"CI timeout drifted for {name}")
    minutes += budget
require(regression["timeout-minutes"] > minutes, "CI regression job leaves no setup/upload overhead")
print("CI release contract and suite budgets match.")
