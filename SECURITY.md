# Security policy

Please [report a vulnerability privately](https://github.com/ktogias/excaliguard/security/advisories/new). Describe the affected release, platform, impact and minimal steps to reproduce it using synthetic data. Keep sensitive details out of public issues.

The latest release is the supported version. This is a community project maintained on a best-effort basis.

## Local data

- The helper controls a dedicated Chrome profile through a private DevTools pipe. Keep that profile exclusively for this application.
- Recovery files can contain private text and embedded images. They are ordinary unencrypted files. A separate sync or backup service configured for Documents may copy them elsewhere.
- New session folders and files are readable only by your user. The installer does not change the permissions of an existing recovery folder, and a symbolic link there is followed. Session folder names reveal when you were drawing.
- `SHA256SUMS` detects a damaged download. It comes from the same release as the installer, so it does not independently prove who published it.
- The web app is served by Excalidraw. Review the [architecture and trust boundaries](docs/architecture.md) before installation.
- Never attach private drawings, Chrome profiles, credentials or unredacted desktop files to bug reports. Test with a new synthetic drawing.
- Run the installer as your regular user. Verify the download against the release checksum and inspect the script before running it.
