# How it works

## Install and launch

The installer runs as the desktop user. It asks Google Chrome to install the [official Excalidraw PWA](https://excalidraw.com/) in a dedicated user data directory using the [PWA domain](https://chromedevtools.github.io/devtools-protocol/tot/PWA/) of the Chrome DevTools Protocol. The app ID and manifest identity are pinned in `src/app.cjs`. Chrome supplies its own launcher, icon and file associations.

The installer checks that the launcher targets this app and profile. It saves the original desktop entry as `original.desktop.bak`, stages the helper, then replaces the desktop entry with one that starts Node.js. The launcher retains the icon and file associations and adds a shortcut to recovery. Reinstalling refreshes the helper and reuses the saved configuration. Removing the helper restores the original launcher.

All paths below are relative to `$XDG_DATA_HOME`, which defaults to `~/.local/share`.

| Path | Contents |
| --- | --- |
| `excalidraw/chrome/` | Dedicated Google Chrome profile, site data and installed PWA |
| `excalidraw/autosave/` | Runtime scripts, configuration, original launcher, license and README |
| `applications/chrome-<app-id>-Default.desktop` | Desktop entry used by the applications menu |

## Runtime boundaries

The Node.js launcher starts the dedicated Chrome process with a private DevTools pipe. It opens no TCP port and starts no system service. The helper has access to that browser process. Use this profile exclusively for Excalidraw. Launching the website in a regular browser tab does not activate the helper.

The controller attaches to page targets on `https://excalidraw.com/` and checks the top-level frame, origin and default execution context. The injected function also checks for a standalone window and the editor route. The editor runs the official site's code. Its network access and browser storage continue to work normally. The helper itself has no analytics or upload endpoint.

Recovery messages carry serialized scene data. The local writer chooses every destination name. It rejects malformed and empty scenes and writes only below the configured recovery root. The page never selects an arbitrary path for a recovery copy. Writes to a user-selected primary file go through Excalidraw and the browser's file permissions.

## Recovery

1. The adapter finds the editor through its React component and subscribes to scene changes. It compares element IDs, versions, referenced image availability and selected canvas settings to ignore selection and viewport changes. A newly loaded image updates recovery even if another image is still missing.
2. During editing it checks approximately every half second, with extra checks on visibility changes and window close. It includes live elements and referenced images. It waits briefly for missing images before marking an incomplete snapshot as partial.
3. The writer creates a timestamped directory. It writes a new temporary file, syncs its contents, and renames the new file into place. Before that rename it hard-links the old latest file into the previous slot unless a partial copy would replace a complete one. When rotation would discard the complete Previous, it keeps a synced separate link to the confirmed partial Latest until replacement commits. A failed replacement can leave that extra recovery file. If the first complete snapshot reached Latest but its final directory sync failed, a partial retry preserves it in Previous. The failed write remains unconfirmed. It syncs the directory around rotation. After checking both file identities, the writer compares the incoming SHA-256 digest with that of the last successfully synced snapshot. Resubmitting the same bytes does not replace Previous. Writes are synchronous, so a slow disk delays the next receipt. A serialized scene longer than 268,435,456 UTF-16 code units is rejected. New files have mode `0600` and new session directories have mode `0700`.
4. Each transmission carries a separate sequence number. After each write attempt the writer reports success or failure. While the writer is busy, ordinary edits coalesce into the latest editor state. The helper captures that state after the receipt or timeout. Only the latest matching receipt counts. A write error is reported immediately. After 30 seconds without confirmation the editor warns the user. To avoid duplicating a slow write, it allows one more second per full 1,048,576 UTF-16 code units in the largest outstanding payload before timing out, up to 286 seconds total. Edits keep the running clock. If the deadline has already expired when a hide or close sends a changed revision, that transmission gets a new clock. Retries back off to at most 15 seconds apart. Hiding or closing the window attempts to submit a changed revision immediately, even while an earlier receipt is pending. It does not duplicate an unchanged pending revision. Only a successful receipt for a complete snapshot can enable a named write. A full disk, unsupported filesystem or missing permissions can prevent recovery. Use a local filesystem supporting hard links, atomic rename and directory sync.

An empty canvas never replaces the last nonempty copy. A new editor session, a scene sharing no element IDs with the previous one, or an externally modified recovery file starts a separate directory. This is a heuristic. Multiple views of the same drawing can produce separate folders. Recovery stores editable scenes and images, without the editor's undo history.

The editor uses the writer's scene size limit before sending JSON over the pipe. If serialization exceeds the browser's string limit or the resulting JSON exceeds the helper's limit, the editor warns the user and skips transmission of that revision. An earlier transmission can still finish, replacing Latest and rotating Previous. Its receipt ends the wait for the earlier write without confirming the oversized drawing or clearing its warning. The receipt deadline continues across edits that cross the size limit. Expiry during an oversized revision ends the earlier wait without clearing the warning or retrying the oversized payload. The next eligible revision then has its own deadline. It waits for a new revision, including a change in image data or file version, before retrying. The writer also enforces the limit independently.

The 2 GiB warning counts English and Greek snapshot files, retained recovery copies and temporary files left by interrupted writes in timestamped session folders. It ignores unrelated files and symbolic links and counts hard links to the same file once. The check never deletes files.

## Named files

A successful manual save in this session arms in-place autosave for an `.excalidraw` file. After a confirmed, complete recovery snapshot and two seconds without changes, the helper checks that the file handle is still active, write access is granted and the size and modification time match its last observation. It uses Excalidraw's save action. After a manual or automatic save it reads the file back and accepts it as the new baseline only if its elements, canvas color and referenced image data URLs match the values captured before saving. Unused image entries may be omitted. The file must also declare type `excalidraw` and numeric version `2`. Malformed JSON, an unsupported format or a mismatch in the compared fields reports a conflict and stops automatic writes. If obtaining the file or reading its text fails, automatic writes stop without reporting a content conflict. Verification reads the entire file and parses the JSON on the editor thread, so large drawings may pause the editor and need extra memory. Pausing named writes leaves recovery running.

The metadata check can miss same-size edits with identical timestamps and races with another writer. Avoid concurrent editors on the same file. Collaboration and view-only mode are excluded. The helper disarms named writes on detected file changes, revoked access, cross-tab scene updates and clearing a previously nonempty drawing, including a manual activation still waiting for its file metadata. New session paths become active only after directory creation and root sync succeed.

## Compatibility

The Chrome PWA protocol, generated desktop entries, React component structure and Excalidraw save actions can change. If an update breaks integration, use Ctrl+S and follow the [troubleshooting guide](troubleshooting.md). The optional live test exercises this boundary using a disposable profile.
