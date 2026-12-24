'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { prepare, publish, verifyPublished } = require('../scripts/release.cjs');

const repo = 'ktogias/excaliguard', tag = 'v0.2.0', runId = '12345';
const commit = 'a'.repeat(40), main = 'b'.repeat(40);
const artifact = '#!/bin/sh\necho verified\n';
const digest = createHash('sha256').update(artifact).digest('hex');
const name = 'excaliguard-release-' + commit + '-1';
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excaliguard-release-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = {
    GITHUB_REPOSITORY: repo, GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_ACTOR: 'ktogias', GITHUB_TRIGGERING_ACTOR: 'ktogias', GITHUB_SHA: main,
  };
  const environment = {
    protection_rules: [{ type: 'required_reviewers', prevent_self_review: false,
      reviewers: [{ type: 'User', reviewer: { login: 'ktogias' } }] }],
    deployment_branch_policy: { protected_branches: true },
  };
  const run = {
    id: Number(runId), repository: { full_name: repo }, head_repository: { full_name: repo },
    path: '.github/workflows/ci.yml@refs/tags/' + tag, event: 'push', head_branch: tag, head_sha: commit,
    status: 'completed', conclusion: 'success', run_attempt: 1,
  };
  const jobs = ['policy', 'fast', 'regression (22)', 'regression (24)', 'merge-candidate'].map((name) =>
    ({ name, status: 'completed', conclusion: 'success', steps: name === 'regression (22)' ?
      [{ name: 'Retain verified release artifact', conclusion: 'success' }] : [] }));
  const assets = ['install.sh', 'SHA256SUMS', 'RELEASE.json'].map((name) => ({ name }));
  const state = {
    env, environment, run, jobs, assets,
    artifactID: 456, tagCommit: commit, secondTagCommit: commit, tagReads: 0,
    artifactContent: artifact, publishedContent: artifact, checksum: digest + '  install.sh\n',
    publishedChecksum: digest + '  install.sh\n', changeArtifactID: false, expired: false,
    ancestor: true, receipt: null, calls: [], isDraft: true, changeRelease: false, assetVersion: 1,
  };
  function files(destination, content, checksum = state.checksum) {
    fs.writeFileSync(path.join(destination, 'install.sh'), content);
    fs.writeFileSync(path.join(destination, 'SHA256SUMS'), checksum);
  }
  const command = (program, args) => {
    state.calls.push([program, ...args]);
    if (program === 'git') {
      if (args[0] === 'rev-parse') return main + '\n';
      if (args[0] === 'merge-base') {
        assert.deepEqual(args, ['merge-base', '--is-ancestor', commit, main]);
        if (!state.ancestor) throw Error('not ancestor');
        return '';
      }
    }
    if (program === 'gh') {
      if (args[0] === 'api') {
        const route = args[1].slice(('repos/' + repo + '/').length);
        if (route === 'environments/release') return JSON.stringify(state.environment);
        if (route === 'git/ref/tags/' + tag)
          return JSON.stringify({ object: { type: 'commit', sha: state.tagReads++ ? state.secondTagCommit : state.tagCommit } });
        if (route === 'actions/runs/' + runId) return JSON.stringify(state.run);
        if (route === 'actions/runs/' + runId + '/attempts/1') return JSON.stringify({ ...state.run, run_attempt: 1, conclusion: state.firstAttemptConclusion ?? state.run.conclusion, status: 'completed' });
        if (route === 'actions/runs/' + runId + '/attempts/2') return JSON.stringify({ ...state.run, run_attempt: 2, conclusion: 'success', status: 'completed' });
        if (/\/attempts\/[12]\/jobs/.test(route)) return JSON.stringify({ jobs: state.jobs });
        if (route.includes('/artifacts?')) return JSON.stringify({ artifacts: [{ name, id: state.artifactID, expired: state.expired },
          ...(state.secondArtifact ? [{ name: name.replace(/-1$/, '-2'), id: 789, expired: false }] : [])] });
        if (route === 'releases/tags/' + tag) return JSON.stringify({ tag_name: tag, draft: false, assets: state.assets });
      }
      if (args[0] === 'run' && args[1] === 'download') {
        assert.equal(args[2], runId);
        assert.ok([name, ...(state.secondArtifact ? [name.replace(/-1$/, '-2')] : [])].includes(args[args.indexOf('--name') + 1]));
        files(args[args.indexOf('--dir') + 1], state.artifactContent);
        if (state.changeArtifactID) state.artifactID++;
        return '';
      }
      if (args[0] === 'release' && args[1] === 'view') {
        const contents = { 'install.sh': state.publishedContent, SHA256SUMS: state.publishedChecksum,
          'RELEASE.json': JSON.stringify(state.receipt) };
        return JSON.stringify({ databaseId: 321, tagName: tag, isDraft: state.isDraft,
          assets: state.assets.map(({ name }) => ({ name, id: name + '-' + state.assetVersion,
            size: Buffer.byteLength(contents[name]), state: 'uploaded', updatedAt: '2026-01-01T00:00:00Z',
            digest: 'sha256:' + createHash('sha256').update(contents[name]).digest('hex') })) });
      }
      if (args[0] === 'release' && args[1] === 'create') {
        assert.ok(args.includes('--draft'));
        assert.ok(args.includes('--verify-tag'));
        assert.ok(!args.includes('--clobber'));
        assert.equal(fs.readFileSync(args[3], 'utf8'), artifact);
        assert.equal(fs.readFileSync(args[4], 'utf8'), digest + '  install.sh\n');
        state.receipt = JSON.parse(fs.readFileSync(args[5], 'utf8'));
        return '';
      }
      if (args[0] === 'release' && args[1] === 'edit') {
        assert.ok(args.includes('--draft=false'));
        assert.ok(args.includes('--verify-tag'));
        assert.equal(state.isDraft, true);
        state.isDraft = false;
        return '';
      }
      if (args[0] === 'release' && args[1] === 'download') {
        const destination = args[args.indexOf('--dir') + 1];
        files(destination, state.publishedContent, state.publishedChecksum);
        fs.writeFileSync(path.join(destination, 'RELEASE.json'), JSON.stringify(state.receipt));
        if (state.changeRelease) state.assetVersion++;
        return '';
      }
    }
    if (program === 'sh') return '';
    throw Error('Unexpected mocked command: ' + program + ' ' + args.join(' '));
  };
  const create = () => prepare(tag, runId, dir, env, command);
  const created = () => state.calls.filter((args) => args[0] === 'gh' && args[1] === 'release' && args[2] === 'create');
  const promote = () => {
    const next = path.join(dir, 'promote');
    fs.mkdirSync(next);
    const receipt = publish(tag, runId, next, env, command);
    state.approvedReceipt = JSON.stringify(receipt);
    return receipt;
  };
  const published = () => state.calls.filter((args) => args[0] === 'gh' && args[1] === 'release' && args[2] === 'edit');
  const verify = (workflow = false) => {
    const post = path.join(dir, 'post');
    fs.mkdirSync(post);
    return verifyPublished(tag, post, workflow ? { ...env, RELEASE_EXPECTED_RECEIPT: state.approvedReceipt, RELEASE_RUN_ID: runId } : { ...env, GITHUB_EVENT_NAME: 'release',
      GITHUB_REF: 'refs/tags/' + tag, GITHUB_SHA: commit }, command);
  };
  return { state, create, created, promote, published, verify, dir };
}
test('owner prepares a draft from successful exact tag CI, not a local rebuild', (t) => {
  const f = fixture(t);
  const receipt = f.create();
  assert.equal(f.created().length, 1);
  assert.deepEqual(receipt, f.state.receipt);
  assert.equal(receipt.artifact_id, 456);
  assert.equal(receipt.installer_sha256, digest);
  assert.equal(f.published().length, 0, 'prepare never publishes');
  assert.equal(f.state.calls.filter((args) => args[0] === 'sh').length, 0, 'prepare never executes artifact');
  assert.deepEqual(receipt, f.promote());
  assert.equal(f.published().length, 1);
  assert.deepEqual(receipt, f.verify(true));
  assert.equal(f.created().length, 1);
  assert.ok(f.state.calls.some((args) => args[0] === 'sh' && args.at(-1) === '--help'));
});
test('draft preparation fails closed before any release write for unauthorized or unverified inputs', (t) => {
  for (const [label, change, error] of [
    ['non-owner', (s) => { s.env.GITHUB_ACTOR = 'other'; }, /owner dispatching/],
    ['non-main', (s) => { s.env.GITHUB_REF = 'refs/heads/feature'; }, /owner dispatching/],
    ['non-owner rerun', (s) => { s.env.GITHUB_TRIGGERING_ACTOR = 'other'; }, /owner dispatching/],
    ['unprotected environment', (s) => { s.environment.protection_rules = []; }, /Configure the release environment/],
    ['unknown self review setting', (s) => { delete s.environment.protection_rules[0].prevent_self_review; }, /Configure the release environment/],
    ['malformed self review setting', (s) => { s.environment.protection_rules[0].prevent_self_review = 'false'; }, /Configure the release environment/],
    ['not integrated', (s) => { s.ancestor = false; }, /not ancestor/],
    ['PR run', (s) => { s.run.event = 'pull_request'; }, /not successful tag CI/],
    ['wrong commit', (s) => { s.run.head_sha = 'c'.repeat(40); }, /not successful tag CI/],
    ['failed CI', (s) => { s.run.conclusion = 'failure'; }, /not successful tag CI/],
    ['missing gate', (s) => { s.jobs.pop(); }, /Missing successful required job/],
    ['skipped artifact upload', (s) => { s.jobs[2].steps[0].conclusion = 'skipped'; }, /upload did not succeed/],
    ['corrupt installer', (s) => { s.artifactContent += 'modified'; }, /checksum do not match/],
    ['expired artifact', (s) => { s.expired = true; }, /unexpired verified CI artifact/],
    ['replacement artifact', (s) => { s.changeArtifactID = true; }, /Artifact identity changed/],
    ['tag moved', (s) => { s.secondTagCommit = 'c'.repeat(40); }, /tag moved/],
  ]) {
    const f = fixture(t);
    change(f.state);
    assert.throws(f.create, error, label);
    assert.equal(f.created().length, 0, label);
  }
});
test('post-publication verification rejects substituted assets even with a matching substituted checksum', (t) => {
  const f = fixture(t);
  f.create();
  f.promote();
  const altered = artifact + '# changed after approval\n';
  f.state.publishedContent = altered;
  // Even if the release checksum and provenance are updated together, the
  // retained tag CI artifact remains the verification authority.
  const realDigest = createHash('sha256').update(altered).digest('hex');
  f.state.receipt.installer_sha256 = realDigest;
  f.state.publishedChecksum = realDigest + '  install.sh\n';
  assert.throws(f.verify, /do not match the retained/);
  assert.equal(f.created().length, 1);
  assert.equal(f.state.calls.filter((args) => args[0] === 'sh').length, 0, 'unverified code was not executed');
});

test('publish is a separate owner-approved operation and fails closed if the draft was edited', (t) => {
  for (const [label, change, error] of [
    ['non-owner', (s) => { s.env.GITHUB_ACTOR = 'other'; }, /owner dispatching/],
    ['already published', (s) => { s.isDraft = false; }, /requested draft/],
    ['modified draft', (s) => {
      s.publishedContent += '# altered draft\n';
      const changed = createHash('sha256').update(s.publishedContent).digest('hex');
      s.publishedChecksum = changed + '  install.sh\n';
      s.receipt.installer_sha256 = changed;
    }, /do not match the retained/],
    ['wrong approved run', (s) => { s.receipt.run_id = '999'; }, /disagrees with the approved CI run/],
    ['edited during download', (s) => { s.changeRelease = true; }, /assets changed during verification/],
  ]) {
    const f = fixture(t);
    f.create();
    change(f.state);
    assert.throws(f.promote, error, label);
    assert.equal(f.published().length, 0, label);
  }
});

test('draft remains bound to its successful historical attempt when tag CI is rerun', (t) => {
  const f = fixture(t);
  const approved = f.create();
  f.state.firstAttemptConclusion = 'success';
  f.state.run.run_attempt = 2;
  f.state.run.conclusion = 'failure';
  assert.deepEqual(f.promote(), approved);
  assert.deepEqual(f.verify(true), approved);
});
test('promotion post-check rejects changed provenance before executing any bytes', (t) => {
  const f = fixture(t);
  f.create(); f.promote();
  f.state.receipt.run_id = '999';
  assert.throws(() => f.verify(true), /approved CI run|approved promotion receipt/);
  assert.equal(f.state.calls.filter((args) => args[0] === 'sh').length, 0);
});

test('another successful attempt of the same run cannot substitute the approved post-publication receipt', (t) => {
  const f = fixture(t);
  f.create(); f.promote();
  f.state.secondArtifact = true;
  f.state.run.run_attempt = 2;
  f.state.receipt.run_attempt = 2;
  f.state.receipt.artifact_id = 789;
  f.state.receipt.artifact_name = name.replace(/-1$/, '-2');
  assert.throws(() => f.verify(true), /approved promotion receipt/);
  assert.equal(f.state.calls.filter((args) => args[0] === 'sh').length, 0);
});
test('historical attempt must itself have succeeded and retain its original artifact', (t) => {
  for (const [change, error] of [
    [(s) => { s.firstAttemptConclusion = 'failure'; }, /not successful tag CI/],
    [(s) => { s.artifactID = 999; }, /Artifact identity changed from recorded provenance/],
  ]) {
    const f = fixture(t);
    f.create();
    change(f.state);
    assert.throws(f.promote, error);
    assert.equal(f.published().length, 0);
  }
});
