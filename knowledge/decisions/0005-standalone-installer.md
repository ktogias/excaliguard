---
type: Decision
title: Publish a self-contained release installer
description: Build one inspectable script from the same tracked sources used for checkout installation.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.standalone-installer
  owners: ["human:ktogias"]
  scope: [excaliguard, distribution]
  relations:
    - {kind: governs, target: /project.md}
    - {kind: references, target: /sources.md}
---

# Publish a self-contained release installer

## Context

A user should be able to install the helper without cloning a repository, fetching a submodule or installing npm packages. Maintaining a second handwritten installer would risk divergence.

## Decision

Generate the release `install.sh` from the tracked runtime, installer, README and license. The Node 22 tag CI job verifies reproducibility and retains that exact installer and checksum as an immutable workflow artifact. Promotion requires a successful tag CI run with all required jobs and the artifact upload, the tag commit integrated into protected main, and owner-authorized dispatch from main through the protected release environment. The draft gate downloads those exact bytes, verifies the checksum and records tag, commit, run, attempt, artifact ID and digest in `RELEASE.json`. It creates a draft without publishing or overwriting a release. After inspection, a separate explicit owner dispatch and protected environment approval revalidate the draft bytes, provenance, tag and asset identity against the recorded successful attempt and original retained artifact before publishing, even if tag CI has since rerun. A read-only post-publication job receives that exact promotion receipt, checks the actual public assets and smoke-tests the verified installer; do not rely solely on a release event because a GITHUB_TOKEN-triggered publication may not start it. The provider does not offer an atomic compare-and-publish transaction; concurrent edits or tag moves are prohibited and the post-check detects mismatches. Rebuilding after publication is diagnostic, not artifact promotion. Keep the checkout entry point small and use the same installer implementation for both routes.

## Consequences

Users can inspect the script before running it and compare its checksum with the release. They still need Chrome, Node.js, xdg-utils and initial network access to the PWA. The small checkout script only works with the rest of the checkout. The release environment must be configured before first promotion; an expired or missing artifact, failed check, moved tag or mismatched bytes blocks the draft. See [the maintainer release procedure](../../docs/knowledge.md#preparing-a-release).

## Evidence

`scripts/bundle.cjs` defines the inputs; `scripts/release.cjs`, `test/release.test.cjs`, and the two GitHub workflows implement and test the gate. The release contract in `ci/release-contract.json` names the required jobs and artifact; `ci/check-release-contract.py` checks the workflow mapping and suite time budgets before integration. Promotion reads the contract as data from the selected immutable tag commit, and binds its digest to the receipt; missing or unsupported historical contracts fail closed. Compare two builds with `./ci/verify release` and inspect the [first release](https://github.com/ktogias/excaliguard/releases/tag/v0.1.0).
