---
type: Decision
title: Require a manual save before updating a named file
description: Keep recovery active when in-place writes are paused or fail a permission or conflict check.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.named-autosave
  owners: ["human:ktogias"]
  scope: [excaliguard, recovery]
  relations:
    - {kind: governs, target: /write-contract.md}
    - {kind: references, target: /sources.md}
---

# Require a manual save before updating a named file

## Context

Opening a drawing can mean inspecting an original or preparing a copy. Automatically writing back on open could change that original. A second editor might also update it while the drawing is open.

## Decision

Use Ctrl+S for a local save. Enable automatic writes only after a successful manual save to a local `.excalidraw` file in this session. Wait for a complete confirmed recovery copy and two seconds of inactivity. Recheck the revision, active handle, permission, size and modification time. Stop on detected conflict and offer Save As.

## Consequences

Users must save manually once per session. Pausing or disarming named writes leaves recovery available. Size and time comparisons can miss same-size edits with identical timestamps or a race after the check. Avoid concurrent writers.

## Evidence

`src/page.cjs` implements the [write contract](../write-contract.md). `test/page.test.cjs` and `scripts/verify-live.cjs` exercise the handoff and conflicts.
