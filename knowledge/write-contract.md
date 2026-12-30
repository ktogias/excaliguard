---
type: Contract
title: Recovery and named file writes
description: The local writer owns snapshot paths. The browser owns selected file handles. In-place saves wait for confirmed recovery, permission, matching file metadata and two seconds of inactivity.
status: draft
generated: {by: openai:codex, at: "2026-12-24T10:52:00Z"}
x-project-knowledge:
  id: excaliguard.contract.writes
  owners: ["human:ktogias"]
  scope: [recovery]
  relations:
    - {kind: governed-by, target: /decisions/0003-unnamed-recovery.md}
    - {kind: governed-by, target: /decisions/0004-named-autosave.md}
    - {kind: references, target: /sources.md}
---

# Recovery and named file writes

## Purpose

Recover an editable scene while respecting the user's choice of primary file.

## Boundary

The browser submits JSON scenes to Node over a private pipe. Node chooses the recovery directory and filenames. The primary file stays behind the browser's file permissions.

## Invariants

- Reject empty or invalid recovery scenes. A deliberate clear does not silently erase the last copy.
- Match each acknowledgment to its transmission. Only a successful receipt for the latest complete snapshot allows an automatic primary write. Refresh recovery as each image becomes available, even when the element version is unchanged. A live image makes the copy partial if it has no file ID, or if its file entry does not contain a string image data URL with a non-whitespace payload. The shared presence predicate checks the data URL shape, not whether the image actually decodes.
- An editor change event observing a cleared nonempty scene immediately invalidates both active named writes and any pending manual-save activation, before debounced recovery capture. A deliberate new manual save, including to an empty drawing, can arm a new session. Opening a file alone does not arm in-place autosave. A successful manual save to a local `.excalidraw` file is required for the session.

## Operations

If the file identities still match and the submitted bytes match the digest of the last successfully synced snapshot, report success without rotating the files. Otherwise sync a temporary file before replacing the latest snapshot. Rotate the old latest snapshot into the previous slot unless doing so would replace a complete copy with a partial one. If rotation is skipped, temporarily retain the confirmed partial Latest through a synced separate hard link; keep it if the replacement directory sync fails. Until the first complete snapshot, both slots can be partial. While a receipt is outstanding, combine ordinary edits and capture the latest state after the receipt or timeout. A changed revision or image completeness can supersede an outstanding transmission on hide or close. Ignore superseded receipts. Hiding or unloading the page attempts immediate capture of a changed revision. An oversized capture preserves any existing retry delay for disk errors. Becoming visible respects both that delay and the image-loading grace period.

After a successful manual save and an idle interval, check the selected handle, permission, scene revision, file size and modification time before invoking the editor's save action. After any save, accept the file as the new baseline only if its elements, canvas color and referenced image data URLs match the values captured before saving. Require type `excalidraw` and numeric version `2`. Malformed JSON, an unsupported format or a mismatch in the compared fields signals a conflict. Failure to obtain or read the file stops automatic writes without claiming a content conflict.

## Failure semantics

If the browser binding throws while submitting a snapshot, report the failure immediately and apply the disk retry delay instead of waiting for a receipt.

Reject recovery JSON longer than 268,435,456 UTF-16 code units before transmission and again before parsing in the writer. Show an oversized drawing warning and skip retries of that revision. An earlier snapshot may still finish on disk. Its receipt ends the wait for the earlier transmission and updates disk retry delays. A failed earlier transmission does not cause the writer to replay stale content over the current drawing. It cannot confirm the oversized drawing, clear the warning or authorize an automatic write to the named file. The original deadline continues across oversized edits. If it expires, the earlier receipt becomes invalid, the size warning stays visible, and the next smaller revision receives its own deadline. Check for expiry on return even if the browser suspended the timer. Recheck after an edit or a change in image data or file version, even if the image length stays the same. Without a successful receipt, named autosave also waits. Manual saves remain available. Temporary file cleanup cannot invalidate a committed snapshot or replace the original write error.

A new recovery session commits its directory, snapshot paths and identities together only after creation and root directory sync succeed. A failure leaves earlier session state intact. If rotation or replacement changes the observed files but directory sync fails, the writer reports failure rather than advancing confirmed identities. The next write starts a fresh folder on identity mismatch, preserving the earlier folder, including its last confirmed copy and last complete copy if present. Retry the same drawing in its unconfirmed folder. Before a partial retry, preserve a complete provisional Latest in Previous. This does not acknowledge the failed write. Remove a new empty folder if its root sync fails. Back off between failed writes. Warn after 30 seconds without a matching receipt. Before failing and retrying, allow one extra second per full 1,048,576 UTF-16 code units in the largest outstanding payload. The total is at most 286 seconds from the first outstanding transmission. Edits cannot reset an unexpired clock. A changed revision sent on hide or close after expiry gets its own deadline, even before the next timer tick. Lost write permission, a failed read after saving or a metadata mismatch disarms the selected file. Report an I/O failure separately from a confirmed content mismatch. Continue independent recovery. The metadata test cannot exclude racing writes. A sudden interruption can lose data newer than the last confirmed snapshot.
