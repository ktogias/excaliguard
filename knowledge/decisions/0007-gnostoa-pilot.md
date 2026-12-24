---
type: Decision
title: Adopt Gnostoa across ExcaliGuard
description: Use Gnostoa across ExcaliGuard to manage project knowledge, guide development and review changes. Document recovery and autosave first.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.gnostoa-pilot
  owners: ["human:ktogias"]
  scope: [excaliguard, maintenance]
  relations:
    - {kind: governs, target: /project.md}
    - {kind: references, target: /sources.md}
---

# Adopt Gnostoa across ExcaliGuard

## Context

Contributors need a consistent way to trace a change from its rationale to the code, tests and review. This applies to the installer, browser integration, file handling and release process.

## Decision

Adopt Gnostoa v0.2.0 as the project-wide knowledge management, development and change-control framework for ExcaliGuard.

Document [local recovery](../recovery.md) and [autosave](../write-contract.md) first because a mistake in either can cost users their work. Apply the same process to changes throughout the project.

## Consequences

Maintainers use the pinned submodule and Python dependencies to validate project records and changes. The installer and the running application work independently of Gnostoa.

Keep generated records in draft until a human owner verifies them. A passing adoption check establishes readiness for review. Keep local evidence and generated context outside the public bundle.

## Evidence

Review `.knowledge/kit.lock.yaml`, `.knowledge/profile.yaml`, `ci/knowledge`, `docs/knowledge.md` and the [source inventory](../sources.md).
