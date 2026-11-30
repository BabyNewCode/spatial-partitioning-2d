/**
 * Sweep and Prune (tri et balayage), d'après I-COLLIDE (Cohen et al., 1995).
 *
 * Les objets sont triés selon le bord gauche de leur boîte (minX = x - r).
 * Pour détecter les collisions, on balaie la liste triée : l'objet courant
 * n'est comparé qu'aux suivants dont le bord gauche précède son bord droit.
 *
 * L'apport d'I-COLLIDE est la cohérence temporelle : d'une image à l'autre,
 * les objets bougent peu, la liste reste presque triée et un tri par
 * insertion la remet en ordre en O(n + s), s étant le nombre d'échanges.
 *
 * Les requêtes de zone et le kNN s'appuient sur une recherche dichotomique
 * dans la liste triée ; elles n'élaguent que selon x, d'où un coût en
 * O(log n + objets de la bande verticale), proportionnel à √n en uniforme.
 *
 * Complexités (n objets, s échanges, m résultats) :
 *  - construction : O(n log n) (tri) ;
 *  - mise à jour : O(n + s), proche de O(n) quand la scène bouge peu,
 *    O(n²) au pire (liste inversée) ;
 *  - requête de zone : O(log n + bande) ;
 *  - collisions : O(n + paires recouvrantes en x), qui dégénère quand
 *    beaucoup d'objets partagent la même plage de x (amas, grands objets) ;
 *  - mémoire : O(n).
 */
import { KnnHeap } from '../core/heaps.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export class SweepAndPrune implements SpatialIndex {
  readonly id = 'sap';
  readonly label = 'Sweep and Prune';

  private world!: World;
  /** Identifiants triés par bord gauche croissant. */
  private order = new Int32Array(0);
  /** Bord gauche de l'objet order[k], rangé à la position k. */
  private keys = new Float64Array(0);
  private heap = new KnnHeap();
  /** Nombre d'échanges du dernier tri par insertion (statistique). */
  lastSwaps = 0;

  build(world: World): void {
    this.world = world;
    const n = world.count;
    const { x, r } = world;
    const ids = new Int32Array(n);
    for (let i = 0; i < n; i++) ids[i] = i;
    const left = new Float64Array(n);
    for (let i = 0; i < n; i++) left[i] = x[i] - r[i];
    ids.sort((a, b) => left[a] - left[b] || a - b);
    this.order = ids;
    this.keys = new Float64Array(n);
    for (let k = 0; k < n; k++) this.keys[k] = left[ids[k]];
  }

  /**
   * Rafraîchit les clés puis trie par insertion. On ne s'appuie pas sur la
   * liste des objets déplacés : il faut de toute façon parcourir la liste
   * pour la retrier.
   */
  update(): void {
    if (this.world.movedCount === 0) {
      this.lastSwaps = 0;
      return;
    }
    const { x, r, count: n } = this.world;
    const order = this.order;
    const keys = this.keys;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      keys[k] = x[i] - r[i];
    }
    let swaps = 0;
    for (let k = 1; k < n; k++) {
      const key = keys[k];
      const id = order[k];
      let j = k - 1;
      while (j >= 0 && keys[j] > key) {
        keys[j + 1] = keys[j];
        order[j + 1] = order[j];
        j--;
        swaps++;
      }
      keys[j + 1] = key;
      order[j + 1] = id;
    }
    this.lastSwaps = swaps;
  }

  /** Première position dont la clé est ≥ v. */
  private lowerBound(v: number): number {
    let lo = 0;
    let hi = this.keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.keys[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Première position dont la clé est > v. */
  private upperBound(v: number): number {
    let lo = 0;
    let hi = this.keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.keys[mid] <= v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0 || minX > maxX || minY > maxY) return out;
    const { x, y, r, maxRadius } = this.world;
    // Un objet qui touche le rectangle a son bord gauche dans [minX - 2·rmax, maxX].
    const lo = this.lowerBound(minX - 2 * maxRadius);
    const hi = this.upperBound(maxX);
    const order = this.order;
    for (let k = lo; k < hi; k++) {
      const i = order[k];
      const xi = x[i];
      const yi = y[i];
      const px = xi < minX ? minX : xi > maxX ? maxX : xi;
      const py = yi < minY ? minY : yi > maxY ? maxY : yi;
      const dx = xi - px;
      const dy = yi - py;
      if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0) return out;
    const { x, y, r, maxRadius } = this.world;
    const lo = this.lowerBound(qx - radius - 2 * maxRadius);
    const hi = this.upperBound(qx + radius);
    const order = this.order;
    for (let k = lo; k < hi; k++) {
      const i = order[k];
      const dx = x[i] - qx;
      const dy = y[i] - qy;
      const rr = r[i] + radius;
      if (dx * dx + dy * dy <= rr * rr) out.push(i);
    }
    return out;
  }

  /**
   * Parcours alterné vers la droite et vers la gauche à partir de la position
   * du point dans la liste. À droite, le centre est au moins à (clé - px) ;
   * à gauche, au plus à (clé + rmax) : ces bornes croissent avec
   * l'éloignement, ce qui permet d'arrêter chaque côté indépendamment.
   */
  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const n = this.world.count;
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, n)));
    if (heap.full) return heap.drainSorted(out);
    const { x, y, maxRadius } = this.world;
    const { order, keys } = this;
    let right = this.lowerBound(px);
    let left = right - 1;
    for (;;) {
      const bRight = right < n ? keys[right] - px : Infinity;
      const gap = left >= 0 ? px - (keys[left] + maxRadius) : Infinity;
      const bLeft = gap > 0 ? gap : left >= 0 ? 0 : Infinity;
      if (bRight === Infinity && bLeft === Infinity) break;
      const worst = heap.worst();
      if (bRight <= bLeft) {
        if (bRight * bRight > worst) break; // l'autre côté est encore plus loin
        const i = order[right++];
        const dx = x[i] - px;
        const dy = y[i] - py;
        heap.offer(dx * dx + dy * dy, i);
      } else {
        if (bLeft * bLeft > worst) break;
        const i = order[left--];
        const dx = x[i] - px;
        const dy = y[i] - py;
        heap.offer(dx * dx + dy * dy, i);
      }
    }
    return heap.drainSorted(out);
  }

  collisions(out: number[]): number[] {
    out.length = 0;
    const { x, y, r, count: n } = this.world;
    const { order, keys } = this;
    for (let a = 0; a < n; a++) {
      const i = order[a];
      const xi = x[i];
      const yi = y[i];
      const ri = r[i];
      const right = xi + ri;
      for (let b = a + 1; b < n && keys[b] <= right; b++) {
        const j = order[b];
        const rr = ri + r[j];
        const dy = yi - y[j];
        if (dy > rr || dy < -rr) continue; // élagage sur y avant le test exact
        const dx = xi - x[j];
        if (dx * dx + dy * dy <= rr * rr) {
          if (i < j) out.push(i, j);
          else out.push(j, i);
        }
      }
    }
    return out;
  }

  memoryBytes(): number {
    return this.order.byteLength + this.keys.byteLength;
  }

  /** Projection des intervalles [minX, maxX] sous le monde, en bandes. */
  debugDraw(sink: DebugSink): void {
    const { x, r } = this.world;
    for (let k = 0; k < this.order.length; k++) {
      const i = this.order[k];
      const row = k % 12;
      const yy = -2 - row * 1.5;
      sink.line(x[i] - r[i], yy, x[i] + r[i], yy, row);
    }
  }
}
