---
type: Project
title: ExcaliGuard
description: A per-user Linux installer for the official Excalidraw PWA with local recovery and opt-in writes to a selected file.
status: draft
generated: {by: openai:codex, at: "2026-12-24T10:52:00Z"}
x-project-knowledge:
  id: excaliguard.project
  owners: ["human:ktogias"]
  scope: [excaliguard]
  relations:
    - {kind: governed-by, target: /decisions/0001-dedicated-pwa.md}
    - {kind: governed-by, target: /decisions/0005-standalone-installer.md}
    - {kind: governed-by, target: /decisions/0006-mit-license.md}
    - {kind: governed-by, target: /decisions/0007-gnostoa-pilot.md}
    - {kind: governed-by, target: /decisions/0008-protected-main.md}
    - {kind: contains, target: /recovery.md}
    - {kind: references, target: /sources.md}
---

# ExcaliGuard

ExcaliGuard installs an isolated Chrome profile and a desktop entry. The runtime starts with that entry. Installation and use require no Gnostoa checkout.

Maintainers use [Gnostoa across ExcaliGuard](decisions/0007-gnostoa-pilot.md) to manage project knowledge, guide development and review changes.

The first knowledge slice covers [local recovery](recovery.md), including the handoff from an unnamed drawing to a user-selected file. Repository ownership is routed to `@ktogias`. Draft status indicates pending human verification. Read the [source inventory](sources.md) before treating an implementation observation as a new requirement.
