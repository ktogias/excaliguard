---
type: Decision
title: Protect main and retain human review authority
description: Require pull requests, current passing checks and resolved conversations for all contributors, including administrators.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.protected-main
  owners: ["human:ktogias"]
  scope: [excaliguard, maintenance]
  relations:
    - {kind: governs, target: /project.md}
    - {kind: references, target: /sources.md}
---

# Protect main and retain human review authority

## Context

A change to automatic writes can destroy user work. Direct pushes skip review of failure cases. Requiring a second human on every change would prevent a sole maintainer from integrating routine work.

## Decision

Protect `main` for administrators too. Require a pull request, up-to-date checks for policy, fast tests, both regression jobs and the merge candidate, and resolution of conversations. Set zero mandatory approving reviews. Treat bot comments as advisory and reserve semantic verification for a human owner.

## Consequences

The maintainer can merge a reviewed change without a second account. A green check cannot confer human verification. A candidate may change its own workflow, test adapter or tests, so required status names alone cannot attest to the verifier itself. For changes to verification or policy, the accountable maintainer compares the diff against the protected base and checks intended passing and failing cases with a trusted verification definition outside the candidate's control. Record the base, candidate and provider test-merge revisions, the independently established expected behavior, commands/results and human disposition before integration. Provider negative-control receipts show the required gate failed and recovered, not that an attempted merge was refused or that future candidate-defined checks are independently trustworthy. No second mandatory human or GitHub approver is required. New reviewer integrations require separate selection. Keep the required status names aligned with workflow changes to avoid blocking merges.

## Evidence

Compare `.github/workflows/ci.yml` with GitHub branch protection. The [negative control](https://github.com/ktogias/excaliguard/actions/runs/51570380402) and [corrected run](https://github.com/ktogias/excaliguard/actions/runs/51570515446) exercise the CI gate.
