# Maintainer guide to project knowledge

ExcaliGuard uses [Gnostoa v0.2.0](https://github.com/ktogias/gnostoa/releases/tag/v0.2.0) for knowledge management, development and change control [across the project](../knowledge/decisions/0007-gnostoa-pilot.md). Installing and running ExcaliGuard requires no Gnostoa tooling.

The first records cover recovery and autosave. What survives a crash before Ctrl+S? When can the helper overwrite a selected file? Which tests exercise these boundaries?

Start with the [decision log](../knowledge/index.md#decisions) for the reasoning behind the installer, recovery, named writes, distribution and review rules. The [project index](../knowledge/index.md) also links to the contract and requirement. The source inventory links behavior to code and tests. Drafts are pending human verification. The [operator guides](troubleshooting.md) remain outside the structured bundle.

## Local verification

Use Python 3.11 or newer with a compatible wheel set, Git and Node.js 22+. From the project root run the following commands. Installation of the application itself requires neither Python nor the submodule.

```sh
git submodule update --init .knowledge-kit
python3 -m venv .venv-knowledge
. .venv-knowledge/bin/activate
python -m pip install --only-binary=:all: --require-hashes -r .knowledge-kit/requirements/runtime.lock
./ci/knowledge check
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

The project chooses a native route with the toolkit policy and no mandatory project image. Fast checks cover the page and writer. Regression runs the complete offline suite. Integration exercises the desktop installer with temporary paths and the browser-controller boundary with test doubles. Smoke builds and inspects the installer. Release checks reproduce and compare its bytes. The browser test is optional because the upstream site can change independently of this repository.

## Working agreement

CI runs on branch pushes, proposed merges, integration and releases. Keep the required policy, fast, regression and merge-candidate checks green. Resolve review threads, record meaningful disagreements and obtain a human decision for semantic changes. The owner is `@ktogias`. Classify proposed changes using the [inherited change policy](../.knowledge/change-control.yaml). Check affected source links and revise the smallest relevant concept. Never promote generated content to stable solely because CI passed.

To update Gnostoa, select a published revision and matching image, verify the release digest and stage the gitlink with its lock. Re-run the adoption check and review the resulting candidate. Keep generated context, Gnostoa's internal knowledge and unrelated project data outside this project.
