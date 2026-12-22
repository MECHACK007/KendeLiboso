const { test } = require('node:test');
const assert = require('node:assert/strict');
const { takenBy } = require('../src/utils/taskActivity');

test('une tâche libre prise par une personne', () => {
  assert.deepEqual(takenBy({ status: 'TODO', assignedTo: [] }, { status: 'TODO', assignedTo: ['amina'] }), ['amina']);
});

test('assignedTo absent avant compte comme libre', () => {
  assert.deepEqual(takenBy({ status: 'TODO' }, { status: 'IN_PROGRESS', assignedTo: ['joel'] }), ['joel']);
});

test('plusieurs personnes assignées d\'un coup', () => {
  assert.deepEqual(takenBy({ assignedTo: [] }, { assignedTo: ['a', 'b'] }), ['a', 'b']);
});

test('création, suppression et tâche terminée ne comptent pas', () => {
  assert.equal(takenBy(null, { assignedTo: ['a'] }), null);
  assert.equal(takenBy({ assignedTo: [] }, null), null);
  assert.equal(takenBy({ assignedTo: [] }, { status: 'DONE', assignedTo: ['a'] }), null);
});

test('changement d\'assigné ou retrait ne comptent pas', () => {
  assert.equal(takenBy({ assignedTo: ['a'] }, { assignedTo: ['b'] }), null);
  assert.equal(takenBy({ assignedTo: ['a'] }, { assignedTo: [] }), null);
  assert.equal(takenBy({ assignedTo: [] }, { assignedTo: [] }), null);
});

test('au plus 5 personnes, valeurs non textuelles ignorées', () => {
  assert.deepEqual(takenBy({ assignedTo: [] }, { assignedTo: ['a', 2, 'b', 'c', 'd', 'e', 'f'] }), ['a', 'b', 'c', 'd', 'e']);
});
