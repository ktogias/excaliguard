# Contributing

Start with a small issue describing the behavior and a minimal drawing that reproduces it. For security reports use the [private reporting process](SECURITY.md). Be respectful, assume good intent and keep feedback focused on the code.

## Development

Use Node.js 22 or newer on Linux. All runtime and test dependencies are built into Node. The following commands run the offline suite and build the standalone installer.

```sh
node --test
node scripts/bundle.cjs
shellcheck install.sh dist/install.sh
(cd dist && sha256sum --check SHA256SUMS && ./install.sh --help)
```

The unit tests use disposable directories, a simulated editor and a mock browser connection. They never need an account or a network connection. GitHub Actions runs them on Node.js 22 and 24.

The optional integration test needs Google Chrome, a working Chrome sandbox and access to excalidraw.com. It draws synthetic rectangles in a temporary headless profile and uses real browser file handles in temporary origin storage in place of the desktop file chooser. It checks recovery, Ctrl+S, Save As, conflict handling and window close.

```sh
node scripts/verify-live.cjs
node scripts/verify-live.cjs --clear-race
```

Set `CHROME_BIN` to an absolute executable path if needed. When testing the installer manually, use a disposable Linux desktop account. Confirm that installing twice preserves the original launcher, then uninstall and verify that the PWA and recovery copies remain.

## Pull requests

- Keep changes small. Include a regression test for behavior changes.
- Update the user guide and both English and Greek runtime text where relevant.
- Keep browser-provided data separate from filesystem paths and preserve the dedicated profile boundary.
- Never commit local profiles, real drawings, generated installers or desktop entries.
- Run the checks above and explain any skipped integration testing.

By submitting a contribution, you agree to license it under the project's [MIT license](LICENSE).

## Project knowledge and review

Check the [decision log](knowledge/index.md#decisions) before revising an existing choice. Use short-lived branches and open a pull request against `main`. See [the maintainer guide](docs/knowledge.md) to initialize the pinned Gnostoa toolkit, run validation and navigate the recovery contract. The installer remains independent of this tooling.

Explain the expected behavior and describe what would fail without your change. For emergency fixes record the incident, authorized human decision, impact, narrowest safe rollback and follow-up review in the pull request. Never bypass repository controls. Treat automated feedback as advisory. A bot cannot verify a claim on a human owner's behalf.
