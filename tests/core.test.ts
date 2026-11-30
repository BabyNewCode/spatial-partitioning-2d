/**
 * Tests unitaires du socle : géométrie, files de priorité, générateur de scènes.
 */
import { describe, expect, it } from 'vitest';
import {
  discIntersectsRect, discsOverlap, nextPrime, pointRectDist2, rectsOverlap,
} from '../src/core/geometry.ts';
import { KnnHeap, MinQueue, VisitMarker } from '../src/core/heaps.ts';
import { Rng } from '../src/core/random.ts';
import { generateWorld } from '../src/core/scenario.ts';

describe('géométrie', () => {
  it('disque / rectangle', () => {
    expect(discIntersectsRect(0, 0, 1, 0.5, -1, 2, 1)).toBe(true); // centre près du bord
    expect(discIntersectsRect(5, 5, 1, 0, 0, 2, 2)).toBe(false);
    // Coin : distance √2 ≈ 1,414 au coin (1, 1).
    expect(discIntersectsRect(0, 0, 1.5, 1, 1, 3, 3)).toBe(true);
    expect(discIntersectsRect(0, 0, 1.4, 1, 1, 3, 3)).toBe(false);
    expect(discIntersectsRect(2, 2, 0.1, 0, 0, 4, 4)).toBe(true); // disque inclus
  });

  it('disque / disque, contact compris', () => {
    expect(discsOverlap(0, 0, 1, 2, 0, 1)).toBe(true);
    expect(discsOverlap(0, 0, 1, 2.0001, 0, 1)).toBe(false);
    expect(discsOverlap(0, 0, 5, 1, 1, 0.1)).toBe(true);
  });

  it('distance point / rectangle et chevauchement de rectangles', () => {
    expect(pointRectDist2(1, 1, 0, 0, 2, 2)).toBe(0);
    expect(pointRectDist2(5, 2, 0, 0, 2, 2)).toBe(9);
    expect(pointRectDist2(-3, -4, 0, 0, 2, 2)).toBe(25);
    expect(rectsOverlap(0, 0, 1, 1, 1, 1, 2, 2)).toBe(true);
    expect(rectsOverlap(0, 0, 1, 1, 1.01, 0, 2, 2)).toBe(false);
  });

  it('nombre premier suivant', () => {
    expect(nextPrime(0)).toBe(2);
    expect(nextPrime(14)).toBe(17);
    expect(nextPrime(97)).toBe(97);
  });
});

describe('files de priorité', () => {
  it('KnnHeap garde les k meilleurs, triés, égalités départagées par identifiant', () => {
    const heap = new KnnHeap(2);
    heap.reset(4);
    const dists = [9, 1, 7, 3, 3, 8, 0.5, 3];
    dists.forEach((d, i) => heap.offer(d, i));
    expect(heap.full).toBe(true);
    // Meilleurs : 0.5 (id 6), 1 (id 1), puis 3 (ids 3, 4, 7) → on garde 3 et 4.
    expect(heap.drainSorted([])).toEqual([6, 1, 3, 4]);
    expect(heap.count).toBe(0);
  });

  it('KnnHeap équivaut à un tri complet sur des données aléatoires', () => {
    const rng = new Rng(1);
    const heap = new KnnHeap();
    for (let t = 0; t < 50; t++) {
      const n = 1 + rng.int(200);
      const k = 1 + rng.int(20);
      const d = Array.from({ length: n }, () => Math.floor(rng.next() * 30));
      heap.reset(Math.min(k, n));
      d.forEach((v, i) => heap.offer(v, i));
      const expected = d
        .map((v, i) => [v, i])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .slice(0, k)
        .map((p) => p[1]);
      expect(heap.drainSorted([])).toEqual(expected);
    }
  });

  it('KnnHeap avec k = 0', () => {
    const heap = new KnnHeap();
    heap.reset(0);
    heap.offer(1, 1);
    expect(heap.drainSorted([])).toEqual([]);
  });

  it('MinQueue renvoie les valeurs par clé croissante', () => {
    const q = new MinQueue<string>();
    const rng = new Rng(3);
    const keys = Array.from({ length: 100 }, () => rng.next());
    keys.forEach((k) => q.push(k, String(k)));
    const popped: number[] = [];
    while (q.size > 0) popped.push(Number(q.pop()));
    expect(popped).toEqual([...keys].sort((a, b) => a - b));
  });

  it('VisitMarker change de génération à chaque requête', () => {
    const m = new VisitMarker();
    m.ensure(10);
    const g1 = m.begin();
    m.array[3] = g1;
    const g2 = m.begin();
    expect(g2).not.toBe(g1);
    expect(m.array[3]).not.toBe(g2);
  });
});

describe('générateur de scènes', () => {
  it('est déterministe à graine égale', () => {
    const a = generateWorld({ count: 300, distribution: 'clustered', sizes: 'variable', seed: 5 });
    const b = generateWorld({ count: 300, distribution: 'clustered', sizes: 'variable', seed: 5 });
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(Array.from(a.r)).toEqual(Array.from(b.r));
  });

  it('garde une densité constante et des centres dans le monde', () => {
    for (const count of [500, 5000]) {
      const w = generateWorld({ count, distribution: 'clustered', sizes: 'homogeneous', density: 0.05 });
      expect(w.width * w.height).toBeCloseTo(count / 0.05, 3);
      for (let i = 0; i < count; i++) {
        expect(w.x[i]).toBeGreaterThanOrEqual(0);
        expect(w.x[i]).toBeLessThanOrEqual(w.width);
        expect(w.y[i]).toBeGreaterThanOrEqual(0);
        expect(w.y[i]).toBeLessThanOrEqual(w.height);
      }
    }
  });

  it('profil de tailles : homogène constant, variable très étalé', () => {
    const h = generateWorld({ count: 2000, distribution: 'uniform', sizes: 'homogeneous' });
    expect(h.maxRadius).toBe(1);
    expect(h.meanRadius).toBeCloseTo(1, 10);
    const v = generateWorld({ count: 2000, distribution: 'uniform', sizes: 'variable' });
    let min = Infinity;
    for (let i = 0; i < v.count; i++) min = Math.min(min, v.r[i]);
    expect(v.maxRadius / min).toBeGreaterThan(15);
  });

  it('la répartition en amas est plus concentrée que l\'uniforme', () => {
    // Indicateur : nombre moyen de voisins dans un rayon fixe.
    const neighbours = (w: ReturnType<typeof generateWorld>): number => {
      let total = 0;
      for (let i = 0; i < 300; i++) {
        for (let j = 0; j < w.count; j++) {
          const dx = w.x[i] - w.x[j];
          const dy = w.y[i] - w.y[j];
          if (i !== j && dx * dx + dy * dy < 25) total++;
        }
      }
      return total / 300;
    };
    const u = generateWorld({ count: 3000, distribution: 'uniform', sizes: 'homogeneous' });
    const c = generateWorld({ count: 3000, distribution: 'clustered', sizes: 'homogeneous' });
    expect(neighbours(c)).toBeGreaterThan(3 * neighbours(u));
  });

  it('scène statique : aucun objet ne bouge', () => {
    const w = generateWorld({ count: 200, distribution: 'uniform', sizes: 'homogeneous', movingFraction: 0 });
    const x0 = Array.from(w.x);
    w.step();
    expect(w.movedCount).toBe(0);
    expect(Array.from(w.x)).toEqual(x0);
  });

  it('les objets mobiles rebondissent et restent dans le monde', () => {
    const w = generateWorld({ count: 500, distribution: 'uniform', sizes: 'homogeneous', maxSpeed: 20 });
    for (let s = 0; s < 50; s++) w.step();
    expect(w.movedCount).toBe(500);
    for (let i = 0; i < w.count; i++) {
      expect(w.x[i]).toBeGreaterThanOrEqual(0);
      expect(w.x[i]).toBeLessThanOrEqual(w.width);
    }
  });
});
