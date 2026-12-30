# ExcaliGuard

**Install Excalidraw on Linux with local autosave and crash recovery.**

[![CI](https://github.com/ktogias/excaliguard/actions/workflows/ci.yml/badge.svg)](https://github.com/ktogias/excaliguard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Draw a shape, close the window by accident, and reopen an editable copy from disk. Recovery starts **before your first Ctrl+S**. Once you choose a file, ExcaliGuard also saves changes back to it.

ExcaliGuard is an independent community project. It installs the [official Excalidraw web app](https://excalidraw.com/) in a dedicated Google Chrome profile and adds a small local helper. It has no affiliation with Excalidraw.

[Ελληνικός οδηγός](docs/guide.el.md) · [Troubleshooting](docs/troubleshooting.md) · [How it works](docs/architecture.md) · [Releases](https://github.com/ktogias/excaliguard/releases)

## Install

You need a Linux graphical desktop, a native installation of Google Chrome with PWA support, Node.js 22 or newer and `xdg-utils`. Internet access is required for the initial PWA installation. Tested on Fedora Workstation with GNOME. The installer uses your desktop account and needs no npm packages or sudo.

Download [install.sh](https://github.com/ktogias/excaliguard/releases/latest/download/install.sh) and [SHA256SUMS](https://github.com/ktogias/excaliguard/releases/latest/download/SHA256SUMS) from the same release into an empty directory. Review the script and run the following commands there.

```sh
sha256sum --check SHA256SUMS
sh install.sh --check
sh install.sh
```

Alternatively, install from a checkout.

```sh
git clone https://github.com/ktogias/excaliguard.git
cd excaliguard
./install.sh
```

The **release** installer contains all runtime files. The smaller `install.sh` in the repository needs the rest of the checkout. The installer stops if another Chrome profile owns the same Excalidraw launcher.

## First drawing

1. Open **Excalidraw** from your applications menu. Draw a rectangle. Look for **Recovery copy ✓** near the bottom of the window.
2. Press **Ctrl+S** and choose a local `.excalidraw` file. After a short editing pause, **Autosave ✓** confirms the named file is up to date. Click the indicator to pause or resume writes to that file. Recovery stays active.
3. Use **Ctrl+Shift+S** to save under another name. On a new session, save manually once to enable in-place writes again.

| When | What gets written |
| --- | --- |
| First nonempty drawing | A local recovery copy, without a file chooser |
| Further edits | The latest and previous recovery snapshots in a timestamped folder |
| After a manual save | The chosen file as well, after about 2–3 idle seconds |
| Canvas cleared | The last nonempty copy stays available |
| External changes detected | In-place writes stop. Recovery continues |

## Recover after a crash

Right-click the Excalidraw launcher and select **Open recovery folder**, or use the path printed by the installer. By default this is `Excalidraw/Recovery` under your XDG Documents directory. Greek installations use `Excalidraw/Ανάκτηση`.

Open the folder for the affected session. Use **Ctrl+O** to open `Latest.excalidraw` or `Previous.excalidraw`, then **Ctrl+Shift+S** to save a separate file. When images are missing, the previous slot preserves the last complete snapshot in that folder, if available. Image presence is checked, not image decoding; inspect the recovered drawing before relying on it. If present after an interrupted replacement, check any `Last confirmed - <UUID>.excalidraw` (Greek: `Τελευταίο επιβεβαιωμένο - <UUID>.excalidraw`) snapshot. Earlier session folders remain on disk until you remove them. At startup the app logs a warning when recovery copies exceed 2 GiB, and shows a desktop notification if `notify-send` is available.

## Update or uninstall

Close the dedicated app before making changes. Run the new release installer to upgrade. You can also use these options with the checkout.

| Command | Effect |
| --- | --- |
| `./install.sh --check` | Check local prerequisites and show paths without installing |
| `./install.sh --lang el` | Use Greek status messages and snapshot filenames |
| `./install.sh --lang en` | Use English. An existing recovery directory stays in place |
| `./install.sh --uninstall` | Restore Chrome's original PWA launcher and remove the helper. Keep the PWA, its profile and all drawings |

For a custom Google Chrome location, set `CHROME_BIN` to an absolute executable path.

## Limits and privacy

- The helper runs with the dedicated app. It uses a private Chrome DevTools pipe with no debugging port. The official web app retains its normal network behavior.
- Files contain editable scene data, including embedded images. Check whether your Documents folder is synchronized by another service. Recovery copies are unencrypted.
- Live collaboration and view-only mode are excluded. Avoid editing the same file concurrently. The conflict check uses size and modification time and cannot catch every race. After each save the helper also checks that the file contains the drawing it saved.
- A crash can lose changes since the last confirmed write. Use regular backups. Keep recovery on a local filesystem supporting hard links and directory sync.
- Chrome and Excalidraw updates may change the integration. If the indicator is missing during editing, save manually and check the [troubleshooting guide](docs/troubleshooting.md).

## Development

Run `node --test` for offline tests, `node scripts/verify-live.cjs` for the optional browser test and `node scripts/bundle.cjs` to build the standalone installer and checksum in `dist/`.

See [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), the [changelog](CHANGELOG.md) and the [MIT license](LICENSE).
