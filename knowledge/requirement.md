---
type: Requirement
title: Preserve unsaved work
description: Keep an editable recovery snapshot before a drawing is named, preserve the last nonempty scene on clear, and stop automatic named writes on detected external changes.
status: draft
generated: {by: openai:codex, at: "2026-12-24T10:52:00Z"}
x-project-knowledge:
  id: excaliguard.requirement.preserve-work
  owners: ["human:ktogias"]
  scope: [recovery]
  relations:
    - {kind: references, target: /write-contract.md}
---

# Preserve unsaved work

A user who draws and accidentally closes the window must be able to reopen the latest confirmed copy without having pressed Ctrl+S. For successive snapshots in one recovery folder, retain the preceding snapshot, giving priority to the last complete drawing when images are missing. Start a new folder for an unrelated scene or an externally modified recovery file and leave the earlier folder intact. Loss of edits since the latest acknowledgment remains possible.

Pausing automatic writes to the selected file must leave recovery enabled. If a conflict is detected, keep the external version untouched and offer Save As. Clearing a nonempty canvas must preserve the last nonempty recovery copy.
