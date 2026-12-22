/**
 * Tests de l'événement de fusion (fenêtre après fusion, 22 déc. 2026).
 * Sans dépendance : node --test test/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { progressPercent, crossedCamps, buildMergeEvent, mergeEventId } = require('../src/utils/mergeEvent');

const task = (n, extra = {}) => ({ id: `task_${n}`, number: n, title: `Tâche ${n}`, assignedTo: [], ...extra });
const milestones = [
  { threshold: 25, name: 'Camp des Brumes' },
  { threshold: 50, name: 'Camp du Col' },
  { threshold: 75, name: 'Camp des Neiges' },
  { threshold: 100, name: 'Sommet' },
];

test('progression : même arrondi que le trigger, 0 sans tâche', () => {
  assert.equal(progressPercent(1, 3), 33);
  assert.equal(progressPercent(2, 3), 67);
  assert.equal(progressPercent(0, 0), 0);
  assert.equal(progressPercent(5, 4), 100);
});

test('camps franchis : seuils strictement dépassés depuis avant, atteints après', () => {
  assert.deepEqual(crossedCamps(20, 30, milestones), [{ threshold: 25, name: 'Camp des Brumes' }]);
  assert.deepEqual(crossedCamps(25, 49, milestones), []);
  assert.deepEqual(crossedCamps(40, 100, milestones).map((c) => c.threshold), [50, 75, 100]);
});

test('camp sans jalon du même seuil : nom vide', () => {
  assert.deepEqual(crossedCamps(0, 25, []), [{ threshold: 25, name: null }]);
});

test('fusion qui termine 2 tâches sur 8 : 25 %, camp franchi', () => {
  const e = buildMergeEvent({
    kind: 'merge',
    completed: [task(3), task(7, { assignedTo: ['amina'] })],
    before: { done: 0, total: 8 },
    after: { done: 2, total: 8 },
    milestones,
    source: { prNumber: 12, url: 'https://github.com/o/r/pull/12', branch: 'develop', githubLogin: 'chef' },
  });
  assert.equal(e.kind, 'merge');
  assert.deepEqual(e.taskIds, ['task_3', 'task_7']);
  assert.equal(e.tasks[1].assignedTo[0], 'amina');
  assert.equal(e.progressBefore, 0);
  assert.equal(e.progressAfter, 25);
  assert.equal(e.tasksDone, 2);
  assert.equal(e.tasksTotal, 8);
  assert.deepEqual(e.campsCrossed, [{ threshold: 25, name: 'Camp des Brumes' }]);
  assert.equal(e.prNumber, 12);
});

test('rien de terminé : pas d\'événement', () => {
  assert.equal(buildMergeEvent({ kind: 'merge', completed: [], before: { done: 1, total: 2 }, after: { done: 1, total: 2 } }), null);
});

test('titre tronqué à 140 caractères et 50 tâches au plus', () => {
  const many = Array.from({ length: 60 }, (_, i) => task(i + 1, { title: 'x'.repeat(200) }));
  const e = buildMergeEvent({ kind: 'merge', completed: many, before: { done: 0, total: 60 }, after: { done: 60, total: 60 } });
  assert.equal(e.tasks.length, 50);
  assert.equal(e.tasks[0].title.length, 140);
});

test('push direct du chef en solo : kind push, pas de numéro de PR', () => {
  const e = buildMergeEvent({
    kind: 'push',
    completed: [task(1)],
    before: { done: 0, total: 1 },
    after: { done: 1, total: 1 },
    source: { sha: 'abc1234', branch: 'develop' },
  });
  assert.equal(e.kind, 'push');
  assert.equal(e.prNumber, null);
  assert.equal(e.progressAfter, 100);
  assert.deepEqual(e.campsCrossed.map((c) => c.threshold), [25, 50, 75, 100]);
});

test('identifiant stable : pr-N pour une fusion, push-sha en solo', () => {
  assert.equal(mergeEventId({ kind: 'merge', prNumber: 12 }), 'pr-12');
  assert.equal(mergeEventId({ kind: 'push', sha: 'ABC1234' }), 'push-abc1234');
  assert.equal(mergeEventId({ kind: 'push', sha: '../x' }), null);
  assert.equal(mergeEventId({ kind: 'merge', prNumber: null }), null);
});
