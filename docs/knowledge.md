# Maintainer guide to project knowledge

ExcaliGuard uses [Gnostoa v0.2.0](https://github.com/ktogias/gnostoa/releases/tag/v0.2.0) for knowledge management, development and change control [across the project](../knowledge/decisions/0007-gnostoa-pilot.md). Installing and running ExcaliGuard requires no Gnostoa tooling.

The first records cover recovery and autosave. What survives a crash before Ctrl+S? When can the helper overwrite a selected file? Which tests exercise these boundaries?

Start with the [decision log](../knowledge/index.md#decisions) for the reasoning behind the installer, recovery, named writes, distribution and review rules. The [project index](../knowledge/index.md) also links to the contract and requirement. The source inventory links behavior to code and tests. Drafts are pending human verification. The [operator guides](troubleshooting.md) remain outside the structured bundle.

## Local verification

Use Python 3.11 or newer with a compatible wheel set installed in a virtual environment (or the selected interpreter’s system site), Git and Node.js 22+. The wrapper ignores ambient Git repository/index pointers and Python environment or user-site imports; it binds its imports to the verified toolkit checkout. Use the actual pinned submodule checkout, not a symlink to a shared clone. From the project root run the following commands. Installation of the application itself requires neither Python nor the submodule.

```sh
git submodule update --init .knowledge-kit
python3 -m venv .venv-knowledge
. .venv-knowledge/bin/activate
python -m pip install --only-binary=:all: --require-hashes -r .knowledge-kit/requirements/runtime.lock
./ci/knowledge check
python3 -P ci/check-release-contract.py
./ci/knowledge context
./ci/verify fast
./ci/verify regression
./ci/verify integration
./ci/verify smoke
./ci/verify release
```

The native route uses the pinned Python source. The gitlink and [lock](../.knowledge/kit.lock.yaml) bind the documentation and tooling to the same revision, public-surface digest and published OCI identity. The image is recorded for traceability. Native execution makes no claim to have run the image. Keep the toolkit checkout free of untracked or ignored files; the wrapper rejects them before Python starts. The policy job runs `./ci/test-knowledge` in a disposable synthetic checkout to check this boundary and prevent a project-root module from shadowing the toolkit. Gnostoa remains a separate Apache-2.0 dependency. ExcaliGuard and its original project records are MIT licensed.

## Reviewing project adoption

For a staged adoption change, run `./ci/knowledge adoption ../excaliguard-evidence` with a fresh output directory outside this repository. Preserve its printed commitment separately. Keep raw evidence outside the public tree because it can contain local paths and the staged diff. Gnostoa v0.2.0 requests runtime observations for fast and regression. The adapter records the Node executable and dependency lock whenever a suite receives a bound observation request. Run integration, smoke and release separately. A READY result still needs an accountable owner's decision.

The project chooses a native route with the toolkit policy and no mandatory project image. Fast checks cover the page and writer. Regression runs the complete offline suite. Integration exercises the desktop installer with temporary paths and the browser-controller boundary with test doubles. Smoke builds and inspects the installer. Release checks reproduce and compare its bytes. The browser test is optional because the upstream site can change independently of this repository. For changes to manual activation, run both `node scripts/verify-live.cjs` and `node scripts/verify-live.cjs --clear-race` with a disposable profile.

## Working agreement

CI runs on branch pushes, proposed merges, integration and releases. Keep the required policy, fast, regression and merge-candidate checks green. Resolve review threads, record meaningful disagreements and obtain a human decision for semantic changes. The owner is `@ktogias`. Classify proposed changes using the [inherited change policy](../.knowledge/change-control.yaml). Check affected source links and revise the smallest relevant concept. Never promote generated content to stable solely because CI passed.

To update Gnostoa, select a published revision and matching image, verify the release digest and stage the gitlink with its lock. Re-run the adoption check and review the resulting candidate. Keep generated context, Gnostoa's internal knowledge and unrelated project data outside this project.

## Preparing a release

The owner should configure GitHub's `release` environment with **ktogias** as
the sole required reviewer, prevent-self-review disabled (one accountable
maintainer), and deployment restricted to protected branches. The workflow
also requires an owner dispatch on `main`. It refuses to create any draft
if the environment protection is absent or different. Do not put secrets
in the environment. See the [GitHub environment guide](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
This is a provider setup requirement before the first promotion, not a claim
that a new environment has already been configured.

1. After owner verification and protected integration, create a stable
   `vMAJOR.MINOR.PATCH` tag on an integrated commit. Let its tag CI complete.
   The Node 22 regression job retains the exact verified installer and checksum
   after the release reproducibility test. Record the run ID; all five
   required jobs must succeed.
2. On trusted `main`, dispatch **Promote verified release** with operation `prepare`, that
   tag and run ID. Approve the protected `release` environment as owner.
   The gate checks run identity, job outcomes, tag ancestry, the original
   artifact ID and digest and the current tag. It reads inert contract JSON from the exact selected tag commit, not mutable main, and includes its digest in the release receipt. Tags lacking the supported contract fail closed. It transfers those bytes
   without rebuilding or executing them and creates only a draft containing
   `install.sh`, `SHA256SUMS` and `RELEASE.json`. Existing releases are not
   overwritten.
3. Inspect the draft, its provenance and tag; then explicitly dispatch the
   same workflow from `main` with operation `publish`, the same tag and
   the same run ID, and approve the release environment again. Publication
   rechecks the draft's bytes, provenance, immutable CI artifact from the recorded attempt (even after a CI rerun), tag and
   asset identities immediately before publishing. It does not rebuild or
   replace assets. Do not edit the draft assets or move tags concurrently;
   the provider does not supply an atomic compare-and-publish transaction.
   Do not publish manually outside this gate.
4. The workflow records the exact approved receipt before it requests publication.
   After an authorized publish dispatch, a separate read-only job runs even if
   the promotion step reports an error. It fails on missing evidence, compares
   the public bytes with the original retained artifact and runs the installer
   help smoke. GitHub's built-in token may suppress the
   subsequent release event, so the separate job is necessary. A
   release:published event also performs the same check as an independent
   warning path. A post-release mismatch is a failed check, not an
   automatic rollback or guarantee that no one downloaded it already.
5. Retain the CI receipt and provenance. The artifact has bounded retention;
   an absent/expired artifact blocks promotion and later re-comparison. Run
   full tag CI again and review its new receipt before preparing a new draft.
   Never substitute newly rebuilt local bytes for the selected CI artifact.
   If a provider write reports an uncertain outcome, inspect the existing
   release state before retrying; the gate will not replace any release.
   A failed or partial draft needs an owner decision before cleanup. If
   publication succeeded but the post-check did not run, verify the released
   assets before calling the delivery successful.

The gate's simulated provider tests run in regression. They do not publish
anything. The real workflow requires an environment and tag already
authorized by the owner; do not dispatch it just to test a pull request.

When a change touches verification itself, preserve the independent trusted
definition and expected outcomes outside that candidate, then record the
exact base, candidate, test-merge and observed positive/negative evidence
for the owner's semantic decision. See [Decision 0008](../knowledge/decisions/0008-protected-main.md).
