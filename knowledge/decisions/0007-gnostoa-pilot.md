---
type: Decision
title: Pilot Gnostoa for the recovery contract
description: Pin Gnostoa for maintainers and require human verification before promoting generated records.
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

# Pilot Gnostoa for the recovery contract

## Context

Implementation and user guides describe the recovery behavior. Future contributors also need to know why automatic writes stop, which evidence supports the behavior and who can change it.

## Decision

Propose Gnostoa v0.2.0 for the [recovery system](../recovery.md). Pin the toolkit revision and lock, use native checks and keep original records in the project bundle. Keep generated records in draft for owner review. Permanent adoption remains pending in [PR #1](https://github.com/ktogias/excaliguard/pull/1).

## Consequences

Maintainers need the submodule and its Python dependencies for validation. End users need neither. A passing adoption check establishes mechanical readiness. The owner still evaluates the meaning of the claims. Keep local evidence and generated context outside the public bundle.

## Evidence

Review `.knowledge/kit.lock.yaml`, `.knowledge/profile.yaml`, `ci/knowledge`, `docs/knowledge.md` and the [source inventory](../sources.md).
