# Changelog

## Unreleased

- Keep the last complete drawing during consecutive partial saves.
- Protect complete provisional copies after a failed sync and avoid rotating a duplicate over the previous drawing.
- Combine ordinary edits while a recovery write is pending and flush changes on hide or close.
- Match receipts to individual snapshots and submit final edits during window close.
- Check the primary launcher and complete profile arguments before changing a desktop entry.
- Cancel stale manual-save activation after clearing a nonempty drawing and keep recovery session paths coherent when a new folder cannot be synced.
- Compare the file's elements with the saved drawing before accepting it as the autosave baseline.
- Back off after failed recovery writes, report missing receipts and avoid accumulating folders when directory sync fails.
- Warn before transmitting an oversized scene and wait for an edit before trying again.
- Detect image replacements even at the same size. Warn after 30 seconds without a receipt and allow extra time for large writes before retrying.
- Keep recovery failures visible in zen mode, full screen and narrow windows. Warn when recovery copies exceed 2 GiB.
- Stop an unresponsive Chrome process started by the installer and ignore a lock left by a crashed one.
- Allow uninstalling with a damaged helper configuration if the launcher and its backup are recognized.
- Treat paths containing a NUL character as damaged configuration and preserve the original settings on uninstall.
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
