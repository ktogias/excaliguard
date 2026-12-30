---
type: Decision
title: Install the official PWA in a dedicated Chrome profile
description: Install per user on Linux and preserve the original desktop launcher for removal.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.dedicated-pwa
  owners: ["human:ktogias"]
  scope: [excaliguard, installation]
  relations:
    - {kind: governs, target: /project.md}
    - {kind: references, target: /sources.md}
---

# Install the official PWA in a dedicated Chrome profile

## Context

Users need one desktop entry for drawing and recovery. A fork of the editor would require tracking upstream releases. Sharing a daily browser profile would expose unrelated browsing to the helper.

## Decision

Ask Chrome to install the official Excalidraw PWA in its own user data directory. Check the app identity and profile before replacing the launcher. Keep the original desktop entry for uninstall and stop on a conflicting profile.

## Consequences

Chrome supplies the editor, icon and file associations. Users need a compatible native Chrome installation. Removing the helper preserves the PWA, its profile and the drawings. Changes in Chrome's launcher format may require an installer update. A marked
installation records its Node executable in the helper configuration. Older
marked installations without that field can migrate when the original launcher backup
for that profile, launcher marker, exact helper command and installed runtime
layout match, even if a version-managed Node executable has moved. Invalid or missing
configuration in a marked installation stops an update; it does not authorize
overwriting the launcher. Uninstall may still restore the verified stock launcher
when the same identity and layout checks pass, and keeps the damaged helper files.

## Evidence

`scripts/install.cjs`, `src/app.cjs` and `test/installer.test.cjs` cover installation, collisions and removal.
