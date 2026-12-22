/**
 * Tests des camps de base : franchis aux seuils de progression (22 déc. 2026).
 * Sans dépendance : node --test test/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { CAMP_THRESHOLDS, isCampCrossed, campStatusChanges } = require('../src/utils/camps');
const { crossedCamps } = require('../src/utils/mergeEvent');

const camps = (statuses = {}) => [
  { id: 'm1', name: 'Camp des Brumes', threshold: 25, status: statuses[25] || 'PENDING' },
  { id: 'm2', name: 'Camp du Col', threshold: 50, status: statuses[50] || 'PENDING' },
  { id: 'm3', name: 'Camp des Neiges', threshold: 75, status: statuses[75] || 'PENDING' },
  { id: 'm4', name: 'Sommet', threshold: 100, status: statuses[100] || 'PENDING' },
];

test('seuils : 25, 50, 75, 100', () => {
  assert.deepEqual(CAMP_THRESHOLDS, [25, 50, 75, 100]);
});

test('un camp est franchi dès que la progression atteint son seuil', () => {
  assert.equal(isCampCrossed(24, 25), false);
  assert.equal(isCampCrossed(25, 25), true);
  assert.equal(isCampCrossed(100, 100), true);
  assert.equal(isCampCrossed(undefined, 25), false);
  assert.equal(isCampCrossed(50, 'x'), false);
});

test('progression à 50 % : les deux premiers camps passent franchis', () => {
  const c = campStatusChanges(camps(), 50);
  assert.deepEqual(c.map((x) => [x.id, x.status, x.crossedNow]), [
    ['m1', 'COMPLETED', true],
    ['m2', 'COMPLETED', true],
  ]);
});

test('camp déjà franchi : aucun changement, pas de seconde annonce', () => {
  assert.deepEqual(campStatusChanges(camps({ 25: 'COMPLETED' }), 30), []);
});

test('toutes les tâches du camp terminées ne suffisent plus : seul le seuil compte', () => {
  // Ancienne règle : un camp passait franchi quand ses tâches étaient toutes
  // terminées. Ici, 20 % : le camp de 25 % marqué COMPLETED redevient PENDING.
  const c = campStatusChanges(camps({ 25: 'COMPLETED' }), 20);
  assert.deepEqual(c.map((x) => [x.id, x.status, x.crossedNow]), [['m1', 'PENDING', false]]);
});

test('nouvelles tâches : la progression retombe, le camp redevient à atteindre', () => {
  const c = campStatusChanges(camps({ 25: 'COMPLETED', 50: 'COMPLETED' }), 40);
  assert.deepEqual(c.map((x) => [x.id, x.status]), [['m2', 'PENDING']]);
});

test('jalon sans seuil valable : ignoré', () => {
  assert.deepEqual(campStatusChanges([{ id: 'x', name: 'Bizarre' }], 100), []);
});

test('fenêtre après fusion et trigger d\'accord : mêmes camps franchis', () => {
  for (const [before, after] of [[0, 25], [20, 60], [24, 74], [74, 100], [50, 50]]) {
    const fromMerge = crossedCamps(before, after, camps()).map((x) => x.threshold);
    const beforeStatus = Object.fromEntries(CAMP_THRESHOLDS.map((t) => [t, before >= t ? 'COMPLETED' : 'PENDING']));
    const fromTrigger = campStatusChanges(camps(beforeStatus), after)
      .filter((x) => x.crossedNow)
      .map((x) => x.threshold);
    assert.deepEqual(fromMerge, fromTrigger, `${before} -> ${after}`);
  }
});
