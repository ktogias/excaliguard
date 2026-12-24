# Changelog

## Unreleased

- Keep the last complete drawing during consecutive partial saves.
- Match receipts to individual snapshots and submit final edits during window close.
- Check the primary launcher and complete profile arguments before changing a desktop entry.
- Cancel stale manual-save activation after clearing a nonempty drawing and keep recovery session paths coherent when a new folder cannot be synced.
- Add project-wide Gnostoa checks and document recovery and file writes.
- Retain the verified tag CI installer and promote it through separately owner-approved draft and publish operations.

## 0.1.0 — 2026-12-24

First public release of ExcaliGuard for Linux.

- Install the official Excalidraw PWA in a dedicated Google Chrome profile.
- Save two rotating recovery copies per session, including edits made before Ctrl+S.
- Autosave a manually selected file after an editing pause. Pause or resume from the status indicator.
- Stop in-place writes when the file's metadata changes unexpectedly.
- Use English or Greek labels and open recovery files from the desktop launcher.
- Restore the original PWA launcher on uninstall while keeping drawings and recovery files.
