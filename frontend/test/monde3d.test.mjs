/**
 * Tests de la garde de qualité 3D (src/components/ascension/quality.ts)
 * et des décors procéduraux (sapins, coulées de lave) de terrain.ts.
 * Lancer : npm test (Node 22.18 ou plus lit le TypeScript sans compilation).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FPS_BOUNDS, QUALITY, dprFor, higherTier, initialTier, lowerTier } from "../src/components/ascension/quality.ts";
import { CRATER_RADIUS, ISLAND_RADIUS, createNoise, heightAt, lavaFlows, pathPoints, seedFrom, treeSpots } from "../src/components/ascension/terrain.ts";

const desktop = { width: 1440, devicePixelRatio: 2, cores: 8, memory: 8, touch: false };
const goodPhone = { width: 390, devicePixelRatio: 3, cores: 8, memory: 6, touch: true };
const weakPhone = { width: 360, devicePixelRatio: 2, cores: 4, memory: 2, touch: true };

test("niveau de départ selon l'appareil", () => {
  assert.equal(initialTier(desktop), "high");
  assert.equal(initialTier(goodPhone), "medium");
  assert.equal(initialTier(weakPhone), "low");
  // Mémoire inconnue (Safari) : on se fie au reste.
  assert.equal(initialTier({ ...goodPhone, memory: 0 }), "medium");
  // Tablette tactile large : jamais « high ».
  assert.equal(initialTier({ ...desktop, touch: true, width: 1024 }), "medium");
});

test("le rapport de pixels est plafonné, jamais sous 1", () => {
  assert.equal(dprFor("high", 3), 2);
  assert.equal(dprFor("medium", 3), 1.5);
  assert.equal(dprFor("low", 3), 1.25);
  assert.equal(dprFor("high", 1), 1);
  assert.equal(dprFor("low", 0), 1);
});

test("on descend et on remonte d'un niveau, sans dépasser le plafond", () => {
  assert.equal(lowerTier("high"), "medium");
  assert.equal(lowerTier("medium"), "low");
  assert.equal(lowerTier("low"), null);
  assert.equal(higherTier("low", "medium"), "medium");
  assert.equal(higherTier("medium", "medium"), "medium");
  assert.equal(higherTier("medium", "high"), "high");
});

test("chaque niveau est plus léger que le précédent ; ombres seulement en « high »", () => {
  const keys = ["dprMax", "terrainSegments", "envResolution", "stars", "trees", "embers", "smoke", "pathSegments", "radial"];
  for (const k of keys) {
    assert.ok(QUALITY.high[k] >= QUALITY.medium[k], k);
    assert.ok(QUALITY.medium[k] >= QUALITY.low[k], k);
  }
  assert.equal(QUALITY.high.shadows, true);
  assert.equal(QUALITY.medium.shadows, false);
  assert.equal(QUALITY.low.shadows, false);
  assert.deepEqual(FPS_BOUNDS, [30, 55]);
});

test("sapins : dans la forêt, sur l'île, loin du sentier, et toujours les mêmes", () => {
  const n = createNoise(seedFrom("mountain:KendeLiboso"));
  const path = pathPoints("mountain", n);
  const trees = treeSpots(n, 120, path);
  assert.ok(trees.length > 30, `seulement ${trees.length} sapins`);
  assert.ok(trees.length <= 120);
  const peak = heightAt("mountain", n, 0, 0);
  for (const t of trees) {
    assert.ok(Math.hypot(t.x, t.z) < ISLAND_RADIUS);
    assert.ok(t.y / peak <= 0.36 + 1e-9, "pas de sapin dans les neiges");
    assert.ok(Math.abs(t.y - heightAt("mountain", n, t.x, t.z)) < 1e-9, "posé sur le relief");
    assert.ok(path.every((p) => (p[0] - t.x) ** 2 + (p[2] - t.z) ** 2 >= 0.06), "hors du sentier");
  }
  const n2 = createNoise(seedFrom("mountain:KendeLiboso"));
  assert.deepEqual(treeSpots(n2, 120, pathPoints("mountain", n2)), trees);
  assert.deepEqual(treeSpots(n, 0, path), []);
});

test("coulées de lave : partent du cratère et descendent la pente", () => {
  const n = createNoise(seedFrom("volcano:KendeLiboso"));
  const path = pathPoints("volcano", n);
  const flows = lavaFlows(n, 3, path);
  assert.equal(flows.length, 3);
  for (const f of flows) {
    const [first, last] = [f[0], f[f.length - 1]];
    assert.ok(Math.hypot(first[0], first[2]) < CRATER_RADIUS * 1.1);
    assert.ok(Math.hypot(last[0], last[2]) < ISLAND_RADIUS);
    assert.ok(last[1] < first[1], "la lave descend");
  }
});
