---
type: System
title: Local drawing recovery
description: The dedicated Excalidraw window sends editable scenes to a local writer before Ctrl+S. Named saves need a successful manual save in this session and a complete confirmed recovery copy.
status: draft
generated: {by: openai:codex, at: "2026-12-24T10:52:00Z"}
x-project-knowledge:
  id: excaliguard.system.recovery
  owners: ["human:ktogias"]
  scope: [excaliguard, recovery]
  relations:
    - {kind: governed-by, target: /decisions/0002-private-pipe.md}
    - {kind: implements, target: /requirement.md}
    - {kind: conforms-to, target: /write-contract.md}
    - {kind: references, target: /sources.md}
    - {kind: references, target: /project.md}
---

# Local drawing recovery

The launcher starts the dedicated browser. The controller checks the site, page and frame. The adapter listens for editor changes, filters deleted elements and includes the images referenced by the live scene. View-only sessions and collaborative rooms are excluded.

The [write contract](write-contract.md) separates recovery from in-place saves. A failure to write recovery must never look like an acknowledged save. If the editor adapter stops working, use Ctrl+S manually and check the optional live smoke test.

For diagnosis, follow the [implementation and test paths](sources.md). Preserve the distinction between synthetic offline tests and real browser observations.
