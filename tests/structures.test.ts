/**
 * Tests de conformité : chaque structure doit donner exactement les mêmes
 * résultats que la force brute, sur des scènes statiques puis après
 * plusieurs pas de simulation (vérification de la mise à jour).
 */
import { describe, expect, it } from 'vitest';
import { generateWorld, type Distribution, type SizeProfile } from '../src/core/scenario.ts';
import { World } from '../src/core/World.ts';
import { BruteForce } from '../src/structures/BruteForce.ts';
import { DynamicBVH } from '../src/structures/DynamicBVH.ts';
import { STRUCTURES } from '../src/structures/index.ts';
import { LooseQuadtree } from '../src/structures/LooseQuadtree.ts';
import { SweepAndPrune } from '../src/structures/SweepAndPrune.ts';
import { UniformGrid } from '../src/structures/UniformGrid.ts';
import { SpatialHash } from '../src/structures/SpatialHash.ts';
import { expectSameAsReference } from './helpers.ts';

const SCENARIOS: [Distribution, SizeProfile][] = [
  ['uniform', 'homogeneous'],
  ['uniform', 'variable'],
  ['clustered', 'homogeneous'],
  ['clustered', 'variable'],
];

const CANDIDATES = STRUCTURES.filter((s) => s.id !== 'brute');

describe.each(CANDIDATES)('$label', (entry) => {
  it.each(SCENARIOS)('scène statique %s / %s identique à la force brute', (distribution, sizes) => {
    const world = generateWorld({ count: 800, distribution, sizes, seed: 7 });
    const ref = new BruteForce();
    ref.build(world);
    const sut = entry.create();
    sut.build(world);
    expectSameAsReference(world, ref, sut, 1234);
  });

  it.each(SCENARIOS)('scène dynamique %s / %s identique après mises à jour', (distribution, sizes) => {
    // Vitesse élevée pour forcer de nombreux changements de cellule/nœud.
    const world = generateWorld({ count: 600, distribution, sizes, seed: 11, maxSpeed: 3 });
    const ref = new BruteForce();
    ref.build(world);
    const sut = entry.create();
    sut.build(world);
    for (let frame = 1; frame <= 24; frame++) {
      world.step();
      sut.update();
      if (frame % 8 === 0) expectSameAsReference(world, ref, sut, 100 + frame, 10);
    }
  });

  it('scène partiellement mobile (20 % des objets)', () => {
    const world = generateWorld({
      count: 500, distribution: 'uniform', sizes: 'variable', seed: 3, maxSpeed: 2, movingFraction: 0.2,
    });
    const ref = new BruteForce();
    ref.build(world);
    const sut = entry.create();
    sut.build(world);
    for (let frame = 0; frame < 15; frame++) {
      world.step();
      sut.update();
    }
    expectSameAsReference(world, ref, sut, 77, 10);
  });

  it('monde vide', () => {
    const world = new World(0, 100, 100);
    world.computeStats();
    const sut = entry.create();
    sut.build(world);
    const out: number[] = [];
    expect(sut.queryRect(0, 0, 100, 100, out)).toEqual([]);
    expect(sut.queryCircle(50, 50, 10, out)).toEqual([]);
    expect(sut.nearest(50, 50, 3, out)).toEqual([]);
    expect(sut.collisions(out)).toEqual([]);
    sut.update();
    expect(sut.memoryBytes()).toBeGreaterThanOrEqual(0);
  });

  it('un seul objet, k supérieur au nombre d\'objets', () => {
    const world = new World(1, 10, 10);
    world.x[0] = 5;
    world.y[0] = 5;
    world.r[0] = 1;
    world.computeStats();
    const sut = entry.create();
    sut.build(world);
    const out: number[] = [];
    expect(sut.nearest(0, 0, 5, out)).toEqual([0]);
    expect(sut.queryCircle(7, 5, 1, out)).toEqual([0]); // contact exact
    expect(sut.queryRect(6, 6, 9, 9, out)).toEqual([]); // coin hors du disque
    expect(sut.collisions(out)).toEqual([]);
  });

  it('objets superposés au même point et objets sur les bords', () => {
    const n = 60;
    const world = new World(n, 50, 50);
    for (let i = 0; i < n; i++) {
      // 40 objets confondus au centre, 20 sur les bords et les coins.
      const onBorder = i >= 40;
      world.x[i] = onBorder ? [0, 50, 25, 0, 50][i % 5] : 25;
      world.y[i] = onBorder ? [0, 50, 0, 25, 0][i % 5] : 25;
      world.r[i] = 0.5;
    }
    world.computeStats();
    const ref = new BruteForce();
    ref.build(world);
    const sut = entry.create();
    sut.build(world);
    expectSameAsReference(world, ref, sut, 5, 12);
    // Les 40 objets confondus forment C(40, 2) = 780 paires entre eux.
    const pairs = sut.collisions([]).length / 2;
    expect(pairs).toBeGreaterThanOrEqual(780);
  });

  it('un objet géant qui recouvre tout le monde', () => {
    const world = generateWorld({ count: 300, distribution: 'uniform', sizes: 'homogeneous', seed: 9 });
    world.r[0] = world.width; // touche tous les autres objets
    world.computeStats();
    const ref = new BruteForce();
    ref.build(world);
    const sut = entry.create();
    sut.build(world);
    expectSameAsReference(world, ref, sut, 21, 8);
  });
});

describe('invariants internes', () => {
  it('quadtree : effectifs, rattachement et taille des objets cohérents après mises à jour', () => {
    const world = generateWorld({ count: 2000, distribution: 'clustered', sizes: 'variable', seed: 2, maxSpeed: 3 });
    const qt = new LooseQuadtree({ capacity: 6 });
    qt.build(world);
    qt.validate();
    for (let f = 0; f < 20; f++) {
      world.step();
      qt.update();
      qt.validate();
    }
    expect(qt.stats().nodes).toBeGreaterThan(1);
  });

  it('BVH : boîtes emboîtées, hauteurs exactes et arbre équilibré', () => {
    const world = generateWorld({ count: 3000, distribution: 'uniform', sizes: 'variable', seed: 4, maxSpeed: 3 });
    const bvh = new DynamicBVH();
    bvh.build(world);
    bvh.validate();
    for (let f = 0; f < 20; f++) {
      world.step();
      bvh.update();
    }
    bvh.validate();
    // Avec les rotations, la hauteur reste de l'ordre de log2(n).
    expect(bvh.stats().height).toBeLessThan(3 * Math.log2(world.count));
  });

  it('Sweep and Prune : liste triée après mise à jour', () => {
    const world = generateWorld({ count: 1000, distribution: 'uniform', sizes: 'homogeneous', seed: 6, maxSpeed: 2 });
    const sap = new SweepAndPrune();
    sap.build(world);
    world.step();
    sap.update();
    expect(sap.lastSwaps).toBeGreaterThan(0);
    const ids = sap.queryRect(-1e9, -1e9, 1e9, 1e9, []);
    expect(ids.length).toBe(world.count);
    const keys = ids.map((i) => world.x[i] - world.r[i]);
    for (let k = 1; k < keys.length; k++) expect(keys[k]).toBeGreaterThanOrEqual(keys[k - 1]);
  });

  it('grille et hash : la taille de cellule est paramétrable', () => {
    const world = generateWorld({ count: 500, distribution: 'uniform', sizes: 'homogeneous', seed: 8 });
    const ref = new BruteForce();
    ref.build(world);
    for (const cellSize of [0.7, 3, 25]) {
      const grid = new UniformGrid({ cellSize });
      grid.build(world);
      expect(grid.params.cellSize).toBe(cellSize);
      expectSameAsReference(world, ref, grid, cellSize * 10, 6);
      // Petite table pour provoquer de nombreuses collisions de hachage.
      const hash = new SpatialHash({ cellSize, tableSize: 17 });
      hash.build(world);
      expectSameAsReference(world, ref, hash, cellSize * 20, 6);
    }
  });
});
