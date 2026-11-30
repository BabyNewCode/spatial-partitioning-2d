/**
 * Force brute : aucune structure, chaque requête parcourt tous les objets.
 *
 * Elle sert de référence de correction (les tests comparent toutes les
 * autres structures à elle) et de référence de performance.
 *
 * Complexités (n objets, k voisins, m résultats) :
 *  - construction et mise à jour : O(1) ;
 *  - requête de zone : O(n) ;
 *  - k plus proches voisins : O(n log k) ;
 *  - collisions : O(n²), soit n(n-1)/2 tests ;
 *  - mémoire : O(1) en plus du monde.
 */
import { KnnHeap } from '../core/heaps.ts';
import type { SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export class BruteForce implements SpatialIndex {
  readonly id = 'brute';
  readonly label = 'Force brute';
  private world!: World;
  private heap = new KnnHeap();

  build(world: World): void {
    this.world = world;
  }

  update(): void {
    // Rien à synchroniser : les positions sont lues directement dans le monde.
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    const { x, y, r, count } = this.world;
    for (let i = 0; i < count; i++) {
      const xi = x[i];
      const yi = y[i];
      const cx = xi < minX ? minX : xi > maxX ? maxX : xi;
      const cy = yi < minY ? minY : yi > maxY ? maxY : yi;
      const dx = xi - cx;
      const dy = yi - cy;
      if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    const { x, y, r, count } = this.world;
    for (let i = 0; i < count; i++) {
      const dx = x[i] - qx;
      const dy = y[i] - qy;
      const rr = r[i] + radius;
      if (dx * dx + dy * dy <= rr * rr) out.push(i);
    }
    return out;
  }

  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const { x, y, count } = this.world;
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, count)));
    for (let i = 0; i < count; i++) {
      const dx = x[i] - px;
      const dy = y[i] - py;
      heap.offer(dx * dx + dy * dy, i);
    }
    return heap.drainSorted(out);
  }

  collisions(out: number[]): number[] {
    out.length = 0;
    const { x, y, r, count } = this.world;
    for (let i = 0; i < count; i++) {
      const xi = x[i];
      const yi = y[i];
      const ri = r[i];
      for (let j = i + 1; j < count; j++) {
        const dx = xi - x[j];
        const dy = yi - y[j];
        const rr = ri + r[j];
        if (dx * dx + dy * dy <= rr * rr) out.push(i, j);
      }
    }
    return out;
  }

  memoryBytes(): number {
    return 0;
  }
}
