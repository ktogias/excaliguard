# ExcaliGuard maintainer guide

Keep the installer usable from a plain checkout. Gnostoa is only for maintainers.
Use disposable profiles and synthetic scenes in tests. Preserve the existing
launcher, user drawings and private profile boundary. Never commit generated
profiles, evidence bundles or drawings.

Read [Contributing](CONTRIBUTING.md) and [the recovery system](knowledge/recovery.md).
Initialize the pinned dependency with `git submodule update --init .knowledge-kit`.
Consult the relevant workflow under `.knowledge-kit/guidance/workflows/` for the
current task. Use `daily-change-loop.md` for knowledge edits,
`develop-verification-first.md` for implementation,
`configure-continuous-integration.md` for CI changes and
`propose-review-merge-change.md` for pull requests. Check the guardrails in
`.knowledge-kit/guidance/guardrails/non-negotiable.md` for normative changes.
Exclude Gnostoa's own `.knowledge-kit/knowledge/` from project context.

Run `./ci/knowledge check`, `./ci/verify fast` and `./ci/verify regression`.
Include the relevant integration and smoke results in the PR. Keep generated
concepts in draft until a human owner has verified them. Never self-approve or
bypass branch checks.
