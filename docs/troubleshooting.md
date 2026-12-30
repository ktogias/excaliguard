# Troubleshooting

## Find a drawing after a crash

Open **Excalidraw → Open recovery folder** from the desktop launcher's context menu where supported. The installer prints the same path during setup. Sort folders by date. Check the last session from before the crash, including the preceding folder if you already restarted the editor.

1. Use **Ctrl+O** to open `Latest.excalidraw` or `Previous.excalidraw` in the relevant folder. In Greek the files are `Τελευταίο.excalidraw` and `Προηγούμενο.excalidraw`.
2. Check that the drawing and its images are complete.
3. Use **Ctrl+Shift+S** to save your recovered drawing under a new name outside the recovery folder.

If images are missing from Latest, check Previous for the last complete copy in the same folder. After an interrupted replacement, a file whose name starts with `Last confirmed - ` (or `Τελευταίο επιβεβαιωμένο - `) followed by a UUID and ending in `.excalidraw` may contain the last acknowledged partial snapshot. If no complete scene was ever saved there, check older folders. A crash can lose changes made since the last confirmed write.

## No status indicator

Draw a shape in the installed app launched from the applications menu. Exit full screen and zen mode, widen the window and leave view-only or live collaboration mode. An empty canvas has no indicator.

If it is still missing, save with Ctrl+S, close the dedicated app and run `./install.sh --check`. Reinstall if a Chrome update replaced the launcher or if the path to Node changed. Check that you are using Google Chrome from a native Linux package. Flatpak and Snap launchers are untested.

## Installer cannot identify the launcher

Chrome can use the same desktop filename for different profiles. The same warning can also indicate a changed launcher command or a missing or duplicated ExcaliGuard marker. Keep your Chrome profile, drawings and launcher. Compare the primary desktop entry with its original backup and the recorded helper settings before making any changes. A Node upgrade alone is supported when the launcher and configuration still name the same old executable, even after it has disappeared.

## Missing launcher backup

Keep the launcher, helper directory, Chrome profile and recovery copies. A marked launcher needs its matching `original.desktop.bak`. Do not copy the managed launcher into that location.

After an interrupted upgrade, check the hidden `.previous-*` directories next to `autosave`. A directory may still hold the previous helper, its configuration and its original launcher backup. Confirm that the profile and launcher match. If `autosave` is absent, restoring the matching helper directory as a whole also restores its configuration. If only the backup is missing, restore the verified matching backup at the path the installer prints. Never overwrite another installation. When in doubt, keep all copies and ask for help.

An unmarked launcher and an existing `autosave` directory can instead mean that an unrelated directory occupies the expected path. Only if you have verified it is unrelated, preserve it by moving it aside before retrying.

## Installer asks you to close Excalidraw

Close every window of the dedicated app and retry. After a crash the installer ignores a leftover Chrome socket only if the lock names this computer and contains a valid process ID that the installer confirms is no longer running. A lock from another host or a missing, malformed or unreadable lock leaves the profile state unknown, so the installer stops. If the message remains, open and close Excalidraw once so Chrome can replace the lock.

If you see `EPERM` or `EACCES`, the installer lacks permission to inspect the lock or the process. Use the account that owns the dedicated profile. Check the permissions before retrying. Keep the profile and its lock files intact.

## Installer reports an invalid or missing helper configuration

The installer leaves the launcher and files untouched if it cannot validate an existing marked helper's `config.json`. Preserve the helper directory, launcher backup, profile and recovery copies. You can still run `./install.sh --uninstall` if the launcher and its backup are recognized. It restores Chrome's launcher and keeps the helper files in a `.removed-` folder, because the damaged configuration may be the only record of a custom recovery path. To repair the installation instead, correct the configuration from a known good backup or ask for help rather than removing the profile. For a recognized older installation, including the original prototype with matching helper files and launcher backup, upgrading or uninstalling works even if the former absolute `node`, `nodejs` or versioned Node executable is gone. Unknown executable names are not accepted without a match to the current Node executable.

## Installer cannot verify the marked ExcaliGuard launcher

An older helper's files or Node identity may no longer match. This is not evidence that a different Chrome profile owns the launcher. Preserve the launcher, its backup, the helper, the dedicated browser profile and recovery copies. Restore the matching helper files or configuration from a known good backup or ask for help; do not remove a browser profile to fix this message.

## Recovery unconfirmed

The editor has waited 30 seconds for a receipt. A large drawing may still be syncing. Use **Ctrl+S** and verify your manual save before closing the window. Automatic writes to a named file wait for confirmation. If the warning changes to a failure, check disk space and permissions.

## Recovery failed or an image is missing

Manually save with Ctrl+S. Check available disk space and permissions. Recovery needs a local filesystem that supports hard links and directory syncing. An incomplete image may still be loading. Wait for the partial recovery warning to clear and inspect the recovered drawing before relying on it. The helper checks whether the image data URL has a nonempty payload, not whether the image decodes. Automatic writes to the named file wait too. If an image never loads, first copy `Previous.excalidraw` from the session folder to a location outside the recovery folder, because it may still contain the image. Then delete the image from the canvas or insert it again. The next complete snapshots replace the previous copy.

## Drawing too large

Save a separate copy with **Ctrl+Shift+S** and verify it before closing the editor. Manual saves, including **Ctrl+S**, work independently of recovery. The helper rejects a serialized drawing longer than 268,435,456 UTF-16 code units, including embedded images. This can happen with many small images. Both automatic copies can stay out of date even if the disk has space. The helper waits for a change before retrying. After saving the original, split a copy into smaller drawings or reduce the size of its images. Check for a fresh recovery confirmation.

## File unavailable or autosave stopped

The helper stops automatic writes to the selected file if it cannot read the result of a save. Check the file, permissions and recovery status. Use **Ctrl+Shift+S** to keep a separate copy if unsure. After confirming the file is safe to update, a successful manual save can re-enable automatic writes.

## The file changed on disk

Use **Ctrl+Shift+S** and save a separate file. Compare the versions before overwriting either one. A detected conflict stops automatic writes to the main file. Recovery continues.

## Restore the standard launcher

Close the app and run `./install.sh --uninstall`. If Node.js is unavailable, the original desktop file is in `excalidraw/autosave/original.desktop.bak` under your XDG data directory. Inspect it before manually restoring the matching Chrome launcher. Keep the profile and recovery folders.
