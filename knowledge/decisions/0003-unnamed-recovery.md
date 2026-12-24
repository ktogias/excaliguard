---
type: Decision
title: Keep two recovery snapshots before the first save
description: Write editable snapshots on disk, preserve the last nonempty scene and acknowledge completed writes.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.unnamed-recovery
  owners: ["human:ktogias"]
  scope: [excaliguard, recovery]
  relations:
    - {kind: governs, target: /write-contract.md}
    - {kind: references, target: /sources.md}
---

# Keep two recovery snapshots before the first save

## Context

A crash or accidental close can happen before the user chooses a filename. Browser storage alone offers no separate editable file, and a single overwritten snapshot leaves no preceding version to try.

## Decision

Start recovery on the first nonempty local scene. Sync a temporary file, retain the prior snapshot through a hard link unless that would displace a complete copy with an incomplete one, then rename the new file into place and sync the directory. Acknowledge the write only after success. Ignore an empty canvas. Start a separate folder if the writer detects an external change or a scene with no shared element IDs.

## Consequences

Users can open the latest snapshot or, after another successful write in the same folder, the previous one. During a run of partial updates the previous slot keeps the last complete drawing if one exists. When a partial Latest is retained separately, an interrupted replacement after the rename but before confirmation leaves an additional `Last confirmed - <UUID>.excalidraw` (Greek: `Τελευταίο επιβεβαιωμένο - <UUID>.excalidraw`) snapshot. If replacement fails before renaming Latest, the confirmed partial is still in Latest and the extra link is removed when possible. Edits since the last confirmation may be lost. Missing images can leave a partial snapshot. The filesystem must support hard links, rename and directory sync. Old session folders consume disk space until removed.

## Evidence

See the [recovery requirement](../requirement.md), `src/recovery.cjs`, `test/recovery.test.cjs` and `test/page.test.cjs`.
