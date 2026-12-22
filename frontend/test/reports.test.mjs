/**
 * Tests des calculs de la page Rapports (src/lib/reports.ts).
 * Lancer : npm test (Node 22.18 ou plus lit le TypeScript sans compilation).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReport,
  campRows,
  DAY_MS,
  memberRows,
  mergeRows,
  progressSeries,
  schedule,
} from "../src/lib/reports.ts";

const NOW = Date.UTC(2026, 11, 22, 12);
const at = (daysAgo) => ({ toMillis: () => NOW - daysAgo * DAY_MS });
const THRESHOLDS = [25, 50, 75, 100];
const NAMES = ["Camp de base", "Camp des glaciers", "Arête finale", "Sommet"];

function project(extra = {}) {
  return { id: "p1", name: "Test", ownerId: "chef", members: ["chef", "ana"], ascensionTheme: "mountain", ...extra };
}

function task(n, status, assignedTo = [], extra = {}) {
  return { id: `task_${n}`, number: n, title: `Tâche ${n}`, status, assignedTo, ...extra };
}

function merge(id, daysAgo, before, after, tasks = [], extra = {}) {
  return {
    id,
    kind: "merge",
    prNumber: Number(id.replace("pr-", "")) || null,
    url: `https://github.com/o/r/pull/${id}`,
    taskIds: tasks.map((t) => t.id),
    tasks,
    progressBefore: before,
    progressAfter: after,
    tasksDone: 0,
    tasksTotal: 0,
    campsCrossed: [],
    createdAt: at(daysAgo),
    ...extra,
  };
}

test("courbe : début, avant/après chaque fusion, puis aujourd'hui", () => {
  const p = project({ createdAt: at(20) });
  const merges = [merge("pr-2", 5, 40, 60), merge("pr-1", 10, 0, 50)];
  const s = progressSeries(p, merges, 55, NOW);
  assert.deepEqual(
    s.map((x) => x.progress),
    [0, 0, 50, 40, 60, 55], // palier à 0 jusqu'à la première fusion
  );
  assert.equal(s[0].t, NOW - 20 * DAY_MS);
  assert.equal(s.at(-1).t, NOW);
});

test("courbe sans fusion : un point au départ et un aujourd'hui", () => {
  const s = progressSeries(project({ createdAt: at(3) }), [], 0, NOW);
  assert.equal(s.length, 2);
  assert.deepEqual(
    s.map((x) => x.progress),
    [0, 0],
  );
});

test("camps : tâches regroupées par camp, « Sans camp » seulement s'il y en a", () => {
  const milestones = [
    { id: "m25", name: "Base", threshold: 25, status: "COMPLETED", completedAt: at(4) },
    { id: "m50", name: "Glaciers", threshold: 50, status: "PENDING" },
  ];
  const tasks = [
    task(1, "DONE", [], { milestoneId: "m25" }),
    task(2, "TODO", [], { milestoneId: "m25" }),
    task(3, "IN_PROGRESS", [], { milestoneId: "m50" }),
    task(4, "DONE", [], { milestoneId: null }),
    task(5, "TODO", [], { milestoneId: "inconnu" }),
  ];
  const rows = campRows(tasks, milestones, 30, THRESHOLDS, NAMES);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], {
    key: "m25",
    name: "Base",
    threshold: 25,
    done: 1,
    open: 1,
    crossed: true,
    crossedAt: NOW - 4 * DAY_MS,
  });
  assert.equal(rows[1].open, 1);
  assert.equal(rows[2].name, "Arête finale"); // pas de jalon : nom du thème
  assert.equal(rows[4].name, "Sans camp");
  assert.equal(rows[4].done, 1);
  assert.equal(rows[4].open, 1);

  const clean = campRows([task(1, "TODO", [], { milestoneId: "m25" })], milestones, 0, THRESHOLDS, NAMES);
  assert.equal(clean.length, 4);
});

test("contributions : tâches par assigné et fusions qui ont terminé ses tâches", () => {
  const tasks = [
    task(1, "DONE", ["ana"], { doneAt: at(2) }),
    task(2, "DONE", ["ana", "chef"], { doneAt: at(1) }),
    task(3, "TODO", ["chef"]),
    task(4, "DONE", []),
    task(5, "DONE", ["parti"]),
  ];
  const merges = [
    merge("pr-1", 2, 0, 20, [{ id: "task_1", number: 1, title: "", assignedTo: ["ana"] }]),
    // Ancien événement sans assignés : on prend ceux d'aujourd'hui.
    merge("pr-2", 1, 20, 40, [{ id: "task_2", number: 2, title: "" }]),
  ];
  const { members, unassignedDone, formerMembersDone } = memberRows(tasks, merges, ["chef", "ana"]);
  const ana = members.find((m) => m.uid === "ana");
  const chef = members.find((m) => m.uid === "chef");
  assert.deepEqual(ana, { uid: "ana", done: 2, open: 0, merges: 2, lastDoneAt: NOW - DAY_MS });
  assert.deepEqual(chef, { uid: "chef", done: 1, open: 1, merges: 1, lastDoneAt: NOW - DAY_MS });
  assert.equal(members[0].uid, "ana"); // le plus de tâches terminées d'abord
  assert.equal(unassignedDone, 1);
  assert.equal(formerMembersDone, 1);
});

test("dernières fusions : la plus récente d'abord, lien GitHub seulement", () => {
  const merges = [
    merge("pr-1", 9, 0, 25, [], { campsCrossed: [{ threshold: 25, name: null }] }),
    merge("pr-2", 1, 25, 50, [], { url: "https://evil.example/x" }),
    { ...merge("push-abc1234", 3, 25, 25), kind: "push", prNumber: null },
  ];
  const rows = mergeRows(merges);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["pr-2", "push-abc1234", "pr-1"],
  );
  assert.equal(rows[0].url, null);
  assert.equal(rows[1].kind, "push");
  assert.deepEqual(rows[2].camps, ["Camp 25 %"]);
  assert.equal(mergeRows(merges, 1).length, 1);
});

test("calendrier : estimation au rythme moyen et verdicts", () => {
  const merges = [merge("pr-1", 5, 0, 50)];
  // 50 % en 10 jours : 5 %/jour, encore 10 jours.
  const p = (targetDays) =>
    project({ createdAt: at(10), targetDate: targetDays === null ? undefined : at(-targetDays) });

  const onTrack = schedule(p(10), merges, 50, NOW);
  assert.equal(onTrack.daysLeft, 10);
  assert.equal(onTrack.ratePerWeek, 35);
  assert.equal(onTrack.projectedAt, NOW + 10 * DAY_MS);
  assert.equal(onTrack.verdict, "on-track");

  assert.equal(schedule(p(30), merges, 50, NOW).verdict, "ahead");
  const late = schedule(p(4), merges, 50, NOW);
  assert.equal(late.verdict, "late");
  assert.equal(late.gapDays, 6);
  assert.equal(schedule(p(-2), merges, 50, NOW).verdict, "overdue");
  assert.equal(schedule(p(null), merges, 50, NOW).verdict, "no-target");
  assert.equal(schedule(p(null), [], 0, NOW).verdict, "unknown");
  assert.equal(schedule(p(10), [], 0, NOW).verdict, "unknown");
  assert.equal(schedule(p(-2), merges, 100, NOW).verdict, "summit");
});

test("rapport complet : progression des compteurs du projet", () => {
  const r = buildReport({
    project: project({ createdAt: at(10), progress: 33, tasksTotal: 3, tasksDone: 1 }),
    tasks: [task(1, "DONE", ["ana"]), task(2, "IN_REVIEW", ["ana"]), task(3, "TODO")],
    merges: [merge("pr-1", 2, 0, 33, [{ id: "task_1", number: 1, title: "", assignedTo: ["ana"] }])],
    milestones: [],
    memberUids: ["chef", "ana"],
    thresholds: THRESHOLDS,
    defaultCampNames: NAMES,
    now: NOW,
  });
  assert.equal(r.progress, 33);
  assert.deepEqual(r.totals, { total: 3, done: 1, open: 2, inReview: 1, inProgress: 0, todo: 1 });
  assert.equal(r.mergeCount, 1);
  assert.equal(r.camps.at(-1).name, "Sans camp");
  assert.equal(r.series.at(-1).progress, 33);
});
