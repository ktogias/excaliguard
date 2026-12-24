---
type: Decision
title: License ExcaliGuard under MIT
description: Use MIT for the original installer, helper and project documentation while keeping third-party licenses separate.
status: draft
generated: {by: openai:codex, at: "2026-12-24T11:05:00Z"}
x-project-knowledge:
  id: excaliguard.decision.mit-license
  owners: ["human:ktogias"]
  scope: [excaliguard, distribution]
  relations:
    - {kind: governs, target: /project.md}
    - {kind: references, target: /sources.md}
---

# License ExcaliGuard under MIT

## Context

ExcaliGuard is distributed as source and as a self-contained shell script. Downstream maintainers need a clear license for both. The project owner selected MIT for simple redistribution after considering Apache-2.0.

## Decision

Use MIT for ExcaliGuard's original code and documentation. Include the copyright and permission notice in the generated installer. Keep Gnostoa as a separate Apache-2.0 maintainer dependency.

## Consequences

Release changes must preserve the license text. The installer uses the official upstream app and excludes the Gnostoa toolkit. Review the applicable terms before incorporating any third-party source into the bundle.

## Evidence

See the [project license](https://github.com/ktogias/excaliguard/blob/v0.1.0/LICENSE), `scripts/bundle.cjs` and the toolkit's own license in `.knowledge-kit/`.
