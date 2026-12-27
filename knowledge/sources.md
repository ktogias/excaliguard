---
type: Source
title: Recovery source inventory
description: Trace each behavior to the v0.1.0 implementation, regression tests and operator instructions. The editor integration is sensitive to upstream changes.
status: draft
generated: {by: openai:codex, at: "2026-12-24T10:52:00Z"}
x-project-knowledge:
  id: excaliguard.source.recovery
  owners: ["human:ktogias"]
  scope: [recovery]
  relations: []
---

# Recovery source inventory

Baseline [v0.1.0](https://github.com/ktogias/excaliguard/tree/db16f0dba3379db22288c833b2304c0135a656aa) was published on 2026-12-24. The repository owner maintains these sources. Review changes against the checked-out revision. The current branch adds per-write receipts, retention of the last complete snapshot during partial writes, stricter launcher matching and verified artifact promotion after that release. It also invalidates stale manual-save activation on clear and commits new recovery paths only after root sync.

| Question | Implementation | Evidence |
| --- | --- | --- |
| Which browser and window receive the adapter? | `src/launch.cjs`, `src/controller.cjs`, `src/pipe.cjs` | `test/controller.test.cjs` |
| Which edits may reach a named file? | `src/page.cjs` | `test/page.test.cjs`, `scripts/verify-live.cjs` |
| What survives a failed rotation? | `src/recovery.cjs` | `test/recovery.test.cjs` |
| How can a user restore the stock launcher? | `scripts/install.cjs` | `test/installer.test.cjs`, `docs/troubleshooting.md` |
| Which bytes may be published? | `scripts/bundle.cjs`, `scripts/release.cjs`, `.github/workflows/ci.yml`, `.github/workflows/release-draft.yml` | `ci/release-contract.json`, `ci/check-release-contract.py`, `test/release.test.cjs`, tag CI artifact and release receipt |

Inherited policy and human-verified requirements govern intended behavior. Tests and executable sources show what a revision actually does. Operator guides explain use. Generated context is a navigation aid. Record disagreements for owner review before promoting draft claims.
