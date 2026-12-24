---
type: Decision
title: Connect the local helper over a private pipe
description: Limit the browser integration to the dedicated app and let the local writer select recovery paths.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.private-pipe
  owners: ["human:ktogias"]
  scope: [excaliguard, browser]
  relations:
    - {kind: governs, target: /recovery.md}
    - {kind: references, target: /sources.md}
---

# Connect the local helper over a private pipe

## Context

An unnamed drawing has no selected file handle. Recovery needs a local writer that can create a snapshot without prompting the user for a path. A listening service would add a network endpoint to maintain.

## Decision

Start Chrome from the Node.js launcher with a private DevTools pipe. Check the origin, top-level frame, execution context and standalone editor window. Send scene data to the writer, which determines the recovery paths. Leave primary file access to the browser.

## Consequences

The helper can control the dedicated browser process. Keep unrelated browsing out of this profile. Ordinary tabs in another profile have no recovery helper. Upstream changes to the editor's React internals may break the adapter, so retain a live browser test and manual saving.

## Evidence

`src/launch.cjs`, `src/pipe.cjs`, `src/controller.cjs` and `src/page.cjs` implement the boundary. See `test/controller.test.cjs` and `scripts/verify-live.cjs`.
