/**
 * Tests des règles de progression GitHub (décisions du 22 déc. 2026).
 * Sans dépendance : node --test test/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { pushOutcome, pullRequestOutcome, branchOfPush } = require('../src/utils/githubRules');

const CHEF = '1001';
const team = { members: ['collab1'], githubRepo: { trackedBranch: 'develop' } };
const solo = { members: [], githubRepo: { trackedBranch: 'develop' } };

const merged = (base, mergerId) => ({
  action: 'closed',
  pull_request: { merged: true, base: { ref: base }, merged_by: { id: mergerId, login: 'x' } },
});

test('fusion dans develop par le chef : Terminée', () => {
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: merged('develop', 1001) }).status, 'DONE');
});

test('fusion dans develop par un collaborateur : rien', () => {
  const r = pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: merged('develop', 2002) });
  assert.equal(r.status, null);
  assert.equal(r.ignored, 'not-chef');
});

test('fusion par le chef dans une autre branche : rien', () => {
  const r = pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: merged('main', 1001) });
  assert.equal(r.status, null);
  assert.equal(r.ignored, 'other-branch');
});

test('branche suivie réglée sur main : la fusion dans main compte', () => {
  const p = { members: [], githubRepo: { trackedBranch: 'main' } };
  assert.equal(pullRequestOutcome({ project: p, chefGithubId: CHEF, payload: merged('main', 1001) }).status, 'DONE');
});

test('sans branche réglée, develop est suivie par défaut', () => {
  assert.equal(pullRequestOutcome({ project: { members: [] }, chefGithubId: CHEF, payload: merged('develop', 1001) }).status, 'DONE');
});

test('chef sans compte GitHub lié : rien', () => {
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: null, payload: merged('develop', 1001) }).ignored, 'chef-without-github');
});

test('PR fermée sans fusion : rien', () => {
  const payload = { action: 'closed', pull_request: { merged: false, base: { ref: 'develop' } } };
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: CHEF, payload }).status, null);
});

test('PR ouverte : En revue, brouillon : En cours', () => {
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: { action: 'opened', pull_request: {} } }).status, 'IN_REVIEW');
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: { action: 'opened', pull_request: { draft: true } } }).status, 'IN_PROGRESS');
  assert.equal(pullRequestOutcome({ project: team, chefGithubId: CHEF, payload: { action: 'ready_for_review', pull_request: {} } }).status, 'IN_REVIEW');
});

const push = (ref, senderId, extra = {}) => ({ ref, sender: { id: senderId }, ...extra });

test('push sur une branche de travail : En cours', () => {
  assert.equal(pushOutcome({ project: team, chefGithubId: CHEF, payload: push('refs/heads/feat/x', 2002) }).status, 'IN_PROGRESS');
});

test('solo : push direct du chef sur develop : Terminée', () => {
  assert.equal(pushOutcome({ project: solo, chefGithubId: CHEF, payload: push('refs/heads/develop', 1001) }).status, 'DONE');
});

test('solo : push sur develop par quelqu un d autre : En cours', () => {
  const r = pushOutcome({ project: solo, chefGithubId: CHEF, payload: push('refs/heads/develop', 2002) });
  assert.equal(r.status, 'IN_PROGRESS');
  assert.equal(r.ignored, 'not-chef');
});

test('équipe : push direct du chef sur develop ne termine rien', () => {
  const r = pushOutcome({ project: team, chefGithubId: CHEF, payload: push('refs/heads/develop', 1001) });
  assert.equal(r.status, 'IN_PROGRESS');
  assert.equal(r.ignored, 'team-direct-push');
});

test('tags et branches supprimées : ignorés', () => {
  assert.equal(branchOfPush(push('refs/tags/v1', 1001)), null);
  assert.equal(branchOfPush(push('refs/heads/develop', 1001, { deleted: true })), null);
  assert.equal(pushOutcome({ project: solo, chefGithubId: CHEF, payload: push('refs/tags/v1', 1001) }).status, null);
});
