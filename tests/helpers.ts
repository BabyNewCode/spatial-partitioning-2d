/**
 * Outils communs aux tests : comparaison d'une structure à la force brute.
 */
import { expect } from 'vitest';
import { Rng } from '../src/core/random.ts';
import type { SpatialIndex } from '../src/core/SpatialIndex.ts';
import type { World } from '../src/core/World.ts';

/** Ensemble de paires trié, pour comparer deux listes de collisions. */
export function canonicalPairs(flat: number[]): string[] {
  const pairs: string[] = [];
  for (let k = 0; k < flat.length; k += 2) {
    const i = flat[k];
    const j = flat[k + 1];
    expect(i).toBeLessThan(j);
    pairs.push(`${i}-${j}`);
  }
  return pairs.sort();
}

export function sortedCopy(ids: number[]): number[] {
  return [...ids].sort((a, b) => a - b);
}

/**
 * Compare toutes les opérations d'une structure à la référence sur une série
 * de requêtes aléatoires (dont certaines débordent du monde).
 */
export function expectSameAsReference(
  world: World,
  ref: SpatialIndex,
  sut: SpatialIndex,
  seed: number,
  queries = 25,
): void {
  const rng = new Rng(seed);
  const a: number[] = [];
  const b: number[] = [];
  const w = world.width;
  const h = world.height;

  // Collisions : mêmes paires, sans doublon.
  const refPairs = canonicalPairs(ref.collisions(a));
  const sutPairs = canonicalPairs(sut.collisions(b));
  expect(new Set(sutPairs).size, `${sut.label} : doublons dans les collisions`).toBe(sutPairs.length);
  expect(sutPairs, `${sut.label} : collisions`).toEqual(refPairs);

  for (let q = 0; q < queries; q++) {
    // Rectangle de taille variable, parfois à cheval sur un bord.
    const qw = rng.range(0, w * 0.3);
    const qh = rng.range(0, h * 0.3);
    const x0 = rng.range(-0.1 * w, 1.1 * w - qw);
    const y0 = rng.range(-0.1 * h, 1.1 * h - qh);
    expect(sortedCopy(sut.queryRect(x0, y0, x0 + qw, y0 + qh, b)), `${sut.label} : rectangle`).toEqual(
      sortedCopy(ref.queryRect(x0, y0, x0 + qw, y0 + qh, a)),
    );

    const cx = rng.range(-0.1 * w, 1.1 * w);
    const cy = rng.range(-0.1 * h, 1.1 * h);
    const cr = rng.range(0, w * 0.15);
    expect(sortedCopy(sut.queryCircle(cx, cy, cr, b)), `${sut.label} : cercle`).toEqual(
      sortedCopy(ref.queryCircle(cx, cy, cr, a)),
    );

    // kNN : même liste ordonnée (égalités départagées par identifiant).
    const k = [1, 4, 10, 32][q % 4];
    const px = rng.range(-0.2 * w, 1.2 * w);
    const py = rng.range(-0.2 * h, 1.2 * h);
    expect(sut.nearest(px, py, k, b), `${sut.label} : kNN k=${k}`).toEqual(ref.nearest(px, py, k, a));
  }
}
