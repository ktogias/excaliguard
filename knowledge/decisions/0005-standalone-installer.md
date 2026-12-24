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

Generate the release `install.sh` from the tracked runtime, installer, README and license. Publish it with `SHA256SUMS`. Keep the checkout entry point small and use the same installer implementation for both routes.

## Consequences

Users can inspect the script before running it and compare its checksum with the release. They still need Chrome, Node.js, xdg-utils and initial network access to the PWA. The small checkout script only works with the rest of the checkout.

## Evidence

`scripts/bundle.cjs` defines the inputs. Compare two builds with `./ci/verify release` and inspect the [first release](https://github.com/ktogias/excaliguard/releases/tag/v0.1.0).
