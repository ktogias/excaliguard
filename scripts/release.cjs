'use strict';
// Promotion consumes the exact immutable artifact retained by verified tag CI.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const repo = 'ktogias/excaliguard';
const owner = 'ktogias';
const files = ['install.sh', 'SHA256SUMS'];
const provenanceFile = 'RELEASE.json';
function requireThat(condition, message) {
  if (!condition) throw Error(message);
}
function validateTag(tag) {
  requireThat(typeof tag === 'string' && /^v\d+\.\d+\.\d+$/.test(tag), 'Expected a stable tag vMAJOR.MINOR.PATCH.');
}
function validateID(id) {
  requireThat(typeof id === 'string' && /^[1-9]\d*$/.test(id), 'Expected a numeric CI run ID.');
}
function sha(value) {
  requireThat(typeof value === 'string' && /^[0-9a-f]{40}$/.test(value), 'Expected an exact commit SHA.');
  return value;
}
function execute(program, args) {
  const env = { ...process.env };
  if (program !== 'gh') {
    delete env.GH_TOKEN;
    delete env.GITHUB_TOKEN;
  }
  return execFileSync(program, args, { env, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
}
function api(command, route) {
  return JSON.parse(command('gh', ['api', 'repos/' + repo + '/' + route]));
}
function runItems(command, route, key) {
  const pages = JSON.parse(command('gh', [
    'api', 'repos/' + repo + '/' + route + '/' + key + '?per_page=100', '--paginate', '--slurp',
  ]));
  requireThat(Array.isArray(pages) && pages.length > 0 && pages.every((page) => Array.isArray(page?.[key])),
    'Invalid CI response for ' + key);
  return pages.flatMap((page) => page[key]);
}
function tagCommit(command, tag) {
  validateTag(tag);
  let object = api(command, 'git/ref/tags/' + tag).object;
  for (let depth = 0; depth < 8; depth++) {
    const id = sha(object?.sha);
    if (object.type === 'commit') return id;
    requireThat(object.type === 'tag', 'Tag must resolve to a commit.');
    object = api(command, 'git/tags/' + id).object;
  }
  throw Error('Too many nested tags.');
}
function validateEnvironment(environment) {
  const required = environment.protection_rules?.find((rule) => rule.type === 'required_reviewers');
  requireThat(
    required?.reviewers?.length === 1 &&
      required.reviewers[0].type === 'User' &&
      required.reviewers[0].reviewer?.login === owner &&
      required.prevent_self_review === false &&
      environment.deployment_branch_policy?.protected_branches === true,
    'Configure the release environment with the accountable owner as required reviewer and protected branches before creating a draft.',
  );
}
// Read inert JSON from the immutable, already selected tag commit. Never run
// historical code or substitute policy from the current promotion checkout.
function taggedContract(command, commit) {
  let raw, contract;
  try {
    raw = command('git', ['show', sha(commit) + ':ci/release-contract.json']);
    contract = JSON.parse(raw);
  } catch {
    throw Error('Missing or unreadable tagged CI release contract.');
  }
  const validName = (name) => typeof name === 'string' && name.length > 0 && name.length <= 100 &&
    name.trim() === name && !/[\x00-\x1f\x7f]/.test(name);
  requireThat(contract?.schema === 'excaliguard-ci-release-contract/v1' &&
    Array.isArray(contract.jobs) && contract.jobs.length >= 5 && contract.jobs.every(validName) &&
    new Set(contract.jobs).size === contract.jobs.length && contract.jobs.includes(contract.uploadJob) &&
    validName(contract.uploadStep) && typeof contract.artifactPrefix === 'string' &&
    /^[A-Za-z0-9_-]+-$/.test(contract.artifactPrefix), 'Invalid tagged CI release contract.');
  return { contract, contractHash: createHash('sha256').update(raw).digest('hex') };
}
function validateRun(run, jobs, runId, tag, commit, contract) {
  requireThat(
    String(run.id) === runId &&
      run.repository?.full_name === repo &&
      run.head_repository?.full_name === repo &&
      run.path?.split('@')[0] === '.github/workflows/ci.yml' &&
      run.event === 'push' &&
      [tag, 'refs/tags/' + tag].includes(run.head_branch) &&
      run.head_sha === commit &&
      run.status === 'completed' && run.conclusion === 'success' &&
      Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0,
    'Run is not successful tag CI for the exact release commit.',
  );
  for (const name of contract.jobs) {
    const matches = jobs.filter((job) => job.name === name);
    requireThat(matches.length === 1 && matches[0].status === 'completed' &&
      matches[0].conclusion === 'success', 'Missing successful required job: ' + name);
  }
  const upload = jobs.find((job) => job.name === contract.uploadJob).steps?.find(
    (step) => step.name === contract.uploadStep,
  );
  requireThat(upload?.conclusion === 'success', 'Verified release artifact upload did not succeed.');
  return contract.artifactPrefix + commit + '-' + run.run_attempt;
}
function checkFiles(dir, names) {
  requireThat(isDeepStrictEqual(fs.readdirSync(dir).sort(), [...names].sort()), 'Unexpected release asset set.');
  for (const name of names)
    requireThat(fs.lstatSync(path.join(dir, name)).isFile(), 'Release asset must be a regular file: ' + name);
  const digest = createHash('sha256').update(fs.readFileSync(path.join(dir, files[0]))).digest('hex');
  requireThat(fs.readFileSync(path.join(dir, files[1]), 'utf8') === digest + '  install.sh\n',
    'Installer and checksum do not match.');
  return digest;
}
function findArtifact(command, runId, name) {
  const artifacts = runItems(command, 'actions/runs/' + runId, 'artifacts');
  const found = artifacts.filter((item) => item.name === name && item.expired === false);
  requireThat(found.length === 1 && Number.isSafeInteger(found[0].id), 'Expected one unexpired verified CI artifact.');
  return found[0].id;
}
function verifiedArtifact(command, tag, commit, runId, dir, recorded) {
  validateID(runId);
  let run;
  const route = 'actions/runs/' + runId;
  if (recorded !== undefined) {
    requireThat(Number.isSafeInteger(recorded?.run_attempt) && recorded.run_attempt > 0 &&
      Number.isSafeInteger(recorded.artifact_id) && recorded.artifact_id > 0, 'Invalid recorded CI artifact identity.');
    run = api(command, route + '/attempts/' + recorded.run_attempt);
    requireThat(run.run_attempt === recorded.run_attempt, 'CI attempt does not match recorded provenance.');
  } else run = api(command, route);
  requireThat(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0, 'Invalid CI attempt.');
  const jobs = runItems(command, route + '/attempts/' + run.run_attempt, 'jobs');
  const { contract, contractHash } = taggedContract(command, commit);
  const name = validateRun(run, jobs, runId, tag, commit, contract);
  const artifactID = findArtifact(command, runId, name);
  if (recorded !== undefined) requireThat(artifactID === recorded.artifact_id, 'Artifact identity changed from recorded provenance.');
  command('gh', ['run', 'download', runId, '--repo', repo, '--name', name, '--dir', dir]);
  requireThat(findArtifact(command, runId, name) === artifactID, 'Artifact identity changed during download.');
  const digest = checkFiles(dir, files);
  return { schema: 'excaliguard-release/v1', repository: repo, tag, commit,
    run_id: runId, run_attempt: run.run_attempt, artifact_id: artifactID,
    artifact_name: name, contract_sha256: contractHash, installer_sha256: digest };
}
function ownerCommit(tag, env, command, protectedEnvironment = true) {
  requireThat(env.GITHUB_REPOSITORY === repo && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_ACTOR === owner &&
    env.GITHUB_TRIGGERING_ACTOR === owner, 'Release promotion requires the owner dispatching trusted main.');
  requireThat(command('git', ['rev-parse', 'HEAD']).trim() === sha(env.GITHUB_SHA), 'Unexpected promotion checkout.');
  if (protectedEnvironment) validateEnvironment(api(command, 'environments/release'));
  const commit = tagCommit(command, tag);
  command('git', ['merge-base', '--is-ancestor', commit, env.GITHUB_SHA]);
  return commit;
}
function prepare(tag, runId, dir, env, command = execute) {
  validateTag(tag);
  validateID(runId);
  const commit = ownerCommit(tag, env, command);
  const receipt = verifiedArtifact(command, tag, commit, runId, dir);
  fs.writeFileSync(path.join(dir, provenanceFile), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  requireThat(tagCommit(command, tag) === commit, 'Release tag moved during verification.');
  // Do not execute artifact contents in this privileged job. Never replace a release.
  command('gh', ['release', 'create', tag, ...[...files, provenanceFile].map((name) => path.join(dir, name)),
    '--repo', repo, '--draft', '--verify-tag', '--title', tag,
    '--notes', 'Verified CI run ' + runId + ', commit ' + commit + '. Review RELEASE.json, then use the separate owner-approved publish operation.']);
  return receipt;
}
function releaseIdentity(command, tag, draft) {
  const view = JSON.parse(command('gh', ['release', 'view', tag, '--repo', repo,
    '--json', 'databaseId,isDraft,tagName,assets']));
  requireThat(view.tagName === tag && view.isDraft === draft && Number.isSafeInteger(view.databaseId) &&
    isDeepStrictEqual(view.assets?.map((asset) => asset.name).sort(), [...files, provenanceFile].sort()),
    'Release must be in the requested draft/published state with precisely the verified assets and provenance.');
  const assets = view.assets.map(({ name, id, digest, size, state, updatedAt }) => {
    requireThat(typeof id === 'string' && id && /^sha256:[0-9a-f]{64}$/.test(digest) &&
      Number.isSafeInteger(size) && state === 'uploaded', 'Release asset metadata is incomplete: ' + name);
    return { name, id, digest, size, state, updatedAt };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { databaseId: view.databaseId, assets };
}
function inspectRelease(command, tag, commit, dir, isDraft, runId, approvedReceipt) {
  const identity = releaseIdentity(command, tag, isDraft);
  const selected = path.join(dir, 'selected'), retained = path.join(dir, 'retained');
  fs.mkdirSync(selected);
  fs.mkdirSync(retained);
  command('gh', ['release', 'download', tag, '--repo', repo, '--dir', selected,
    ...[...files, provenanceFile].flatMap((name) => ['--pattern', name])]);
  const digest = checkFiles(selected, [...files, provenanceFile]);
  for (const asset of identity.assets) {
    const bytes = fs.readFileSync(path.join(selected, asset.name));
    requireThat(bytes.length === asset.size &&
      'sha256:' + createHash('sha256').update(bytes).digest('hex') === asset.digest,
      'Downloaded release asset does not match provider metadata: ' + asset.name);
  }
  const receipt = JSON.parse(fs.readFileSync(path.join(selected, provenanceFile), 'utf8'));
  if (runId !== undefined) requireThat(receipt?.run_id === runId, 'Draft provenance disagrees with the approved CI run.');
  if (approvedReceipt !== undefined) requireThat(isDeepStrictEqual(approvedReceipt, receipt), 'Public provenance disagrees with the approved promotion receipt.');
  const expected = verifiedArtifact(command, tag, commit, receipt?.run_id, retained, receipt);
  requireThat(isDeepStrictEqual(receipt, expected) && digest === expected.installer_sha256,
    'Release assets do not match the retained CI artifact and provenance.');
  requireThat(tagCommit(command, tag) === commit &&
    isDeepStrictEqual(releaseIdentity(command, tag, isDraft), identity),
    'Release tag or assets changed during verification.');
  return { receipt, selected };
}
function publish(tag, runId, dir, env, command = execute) {
  validateTag(tag);
  validateID(runId);
  const commit = ownerCommit(tag, env, command);
  const { receipt } = inspectRelease(command, tag, commit, dir, true, runId);
  requireThat(typeof env.GITHUB_OUTPUT === 'string' && env.GITHUB_OUTPUT.length > 0,
    'GITHUB_OUTPUT is required for the post-publication receipt.');
  fs.appendFileSync(env.GITHUB_OUTPUT, 'receipt=' + JSON.stringify(receipt) + '\n');
  // Only an explicit second owner dispatch may publish an existing verified
  // draft. No rebuild or replace. A separate read-only job verifies the result.
  command('gh', ['release', 'edit', tag, '--repo', repo, '--draft=false', '--verify-tag']);
  return receipt;
}
function verifyPublished(tag, dir, env, command = execute) {
  validateTag(tag);
  let commit, approvedReceipt, approvedRun;
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    // A publish using GITHUB_TOKEN may not trigger a new release workflow.
    // The promoting workflow therefore has its own read-only post-check job.
    commit = ownerCommit(tag, env, command, false);
    approvedRun = env.RELEASE_RUN_ID;
    validateID(approvedRun);
    requireThat(typeof env.RELEASE_EXPECTED_RECEIPT === 'string' && env.RELEASE_EXPECTED_RECEIPT.length,
      'Missing approved promotion receipt.');
    approvedReceipt = JSON.parse(env.RELEASE_EXPECTED_RECEIPT);
    requireThat(approvedReceipt?.run_id === approvedRun, 'Invalid approved promotion receipt.');
  } else {
    requireThat(env.GITHUB_REPOSITORY === repo && env.GITHUB_EVENT_NAME === 'release' &&
      env.GITHUB_REF === 'refs/tags/' + tag, 'Published release event required.');
    commit = tagCommit(command, tag);
    requireThat(commit === sha(env.GITHUB_SHA), 'Published release tag does not match the event commit.');
  }
  const { receipt, selected } = inspectRelease(command, tag, commit, dir, false, approvedRun, approvedReceipt);
  // Smoke the released installer only after establishing its bytes.
  command('sh', ['-n', path.join(selected, files[0])]);
  command('sh', [path.join(selected, files[0]), '--help']);
  return receipt;
}

module.exports = { prepare, publish, verifyPublished };
if (require.main === module) {
  const [mode, tag, runId] = process.argv.slice(2);
  let dir;
  try {
    requireThat(['prepare', 'publish', 'verify-published'].includes(mode), 'Usage: node scripts/release.cjs prepare|publish TAG RUN_ID | verify-published TAG');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excaliguard-release-'));
    const receipt = mode === 'prepare' ? prepare(tag, runId, dir, process.env) :
      mode === 'publish' ? publish(tag, runId, dir, process.env) : verifyPublished(tag, dir, process.env);
    console.log(JSON.stringify(receipt, null, 2));
  } catch (error) {
    console.error('ExcaliGuard release gate: ' + error.message);
    process.exitCode = 1;
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}
