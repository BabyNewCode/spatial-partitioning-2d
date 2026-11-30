/**
 * Kd-tree statique (Bentley, 1975) sur les centres des objets.
 *
 * Construction récursive : à chaque nœud, on coupe à la médiane selon l'axe
 * où les centres sont le plus étalés (variante de Friedman, Bentley & Finkel
 * 1977, plus robuste que l'alternance stricte x/y face aux amas). La médiane
 * est obtenue par sélection rapide (quickselect) en O(n) par niveau, d'où
 * une construction en O(n log n) et un arbre équilibré de hauteur log2(n/B).
 * Les feuilles regroupent jusqu'à B objets (leafSize).
 *
 * Les objets ayant une taille, chaque nœud mémorise aussi la boîte englobant
 * les disques de son sous-arbre : les requêtes de zone et les collisions
 * élaguent sur cette boîte, le kNN (distance aux centres) sur les plans de
 * coupe, comme dans l'article original.
 *
 * Le kd-tree est une structure statique : insérer ou retirer en gardant
 * l'équilibre est coûteux (Bentley le signale déjà). La mise à jour est donc
 * une reconstruction complète, ce qui est le choix courant en pratique.
 *
 * Complexités (n objets, B = leafSize, m résultats) :
 *  - construction et mise à jour : O(n log n) ;
 *  - requête de zone : O(√n + m) au pire en 2D pour des points ;
 *  - kNN : O(log n) en moyenne pour k petit ;
 *  - collisions (auto-jointure de l'arbre) : O(n log n + paires) en pratique ;
 *  - mémoire : O(n), environ 2n/B nœuds.
 */
import { KnnHeap } from '../core/heaps.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export interface KdTreeOptions {
  /** Nombre maximal d'objets par feuille. */
  leafSize?: number;
}

/** Nombre de nœuds de l'arbre construit sur n objets (coupe à la médiane). */
function countNodes(n: number, leafSize: number): number {
  if (n <= leafSize) return 1;
  const h = n >> 1;
  return 1 + countNodes(h, leafSize) + countNodes(n - h, leafSize);
}

/**
 * Sélection rapide (Hoare) : réordonne idx[lo..hi) pour que idx[k] soit le
 * k-ième plus petit selon coord, les plus petits avant, les plus grands après.
 */
function select(idx: Int32Array, coord: Float64Array, lo: number, hi: number, k: number): void {
  let l = lo;
  let r = hi - 1;
  while (r > l) {
    // Pivot : médiane de trois, pour éviter le pire cas sur des données triées.
    const m = (l + r) >> 1;
    const a = coord[idx[l]];
    const b = coord[idx[m]];
    const c = coord[idx[r]];
    const pivot = a < b ? (b < c ? b : a < c ? c : a) : a < c ? a : b < c ? c : b;
    let i = l;
    let j = r;
    while (i <= j) {
      while (coord[idx[i]] < pivot) i++;
      while (coord[idx[j]] > pivot) j--;
      if (i <= j) {
        const t = idx[i];
        idx[i] = idx[j];
        idx[j] = t;
        i++;
        j--;
      }
    }
    if (k <= j) r = j;
    else if (k >= i) l = i;
    else return;
  }
}

export class KdTree implements SpatialIndex {
  readonly id = 'kdtree';
  readonly label = 'Kd-tree';

  private world!: World;
  private readonly leafSize: number;
  /** Permutation des objets : chaque nœud couvre une plage contiguë de idx. */
  private idx = new Int32Array(0);
  private left = new Int32Array(0);
  private right = new Int32Array(0);
  private start = new Int32Array(0);
  private end = new Int32Array(0);
  private axis = new Uint8Array(0);
  private split = new Float64Array(0);
  /** Boîte englobant les disques du sous-arbre. */
  private bMinX = new Float64Array(0);
  private bMinY = new Float64Array(0);
  private bMaxX = new Float64Array(0);
  private bMaxY = new Float64Array(0);
  private nodeCount = 0;
  private heap = new KnnHeap();
  private stack: number[] = [];

  constructor(options: KdTreeOptions = {}) {
    this.leafSize = Math.max(1, options.leafSize ?? 8);
  }

  build(world: World): void {
    this.world = world;
    this.rebuild();
  }

  update(): void {
    // Scène figée : l'arbre reste valide, inutile de le reconstruire.
    if (this.world.movedCount === 0) return;
    this.rebuild();
  }

  private rebuild(): void {
    const n = this.world.count;
    if (this.idx.length !== n) this.idx = new Int32Array(n);
    for (let i = 0; i < n; i++) this.idx[i] = i;
    const nodes = countNodes(n, this.leafSize);
    if (this.left.length < nodes) {
      this.left = new Int32Array(nodes);
      this.right = new Int32Array(nodes);
      this.start = new Int32Array(nodes);
      this.end = new Int32Array(nodes);
      this.axis = new Uint8Array(nodes);
      this.split = new Float64Array(nodes);
      this.bMinX = new Float64Array(nodes);
      this.bMinY = new Float64Array(nodes);
      this.bMaxX = new Float64Array(nodes);
      this.bMaxY = new Float64Array(nodes);
    }
    this.nodeCount = 0;
    if (n > 0) this.buildNode(0, n);
  }

  private buildNode(lo: number, hi: number): number {
    const node = this.nodeCount++;
    const { x, y, r } = this.world;
    const idx = this.idx;
    this.start[node] = lo;
    this.end[node] = hi;
    if (hi - lo <= this.leafSize) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let k = lo; k < hi; k++) {
        const i = idx[k];
        if (x[i] - r[i] < minX) minX = x[i] - r[i];
        if (y[i] - r[i] < minY) minY = y[i] - r[i];
        if (x[i] + r[i] > maxX) maxX = x[i] + r[i];
        if (y[i] + r[i] > maxY) maxY = y[i] + r[i];
      }
      this.left[node] = -1;
      this.right[node] = -1;
      this.bMinX[node] = minX;
      this.bMinY[node] = minY;
      this.bMaxX[node] = maxX;
      this.bMaxY[node] = maxY;
      return node;
    }
    // Axe de plus grand étalement des centres.
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    for (let k = lo; k < hi; k++) {
      const i = idx[k];
      if (x[i] < cMinX) cMinX = x[i];
      if (x[i] > cMaxX) cMaxX = x[i];
      if (y[i] < cMinY) cMinY = y[i];
      if (y[i] > cMaxY) cMaxY = y[i];
    }
    const ax = cMaxX - cMinX >= cMaxY - cMinY ? 0 : 1;
    const coord = ax === 0 ? x : y;
    const mid = (lo + hi) >> 1;
    select(idx, coord, lo, hi, mid);
    this.axis[node] = ax;
    this.split[node] = coord[idx[mid]];
    const l = this.buildNode(lo, mid);
    const rr = this.buildNode(mid, hi);
    this.left[node] = l;
    this.right[node] = rr;
    // Boîte du nœud = union des boîtes des enfants (calcul ascendant).
    this.bMinX[node] = Math.min(this.bMinX[l], this.bMinX[rr]);
    this.bMinY[node] = Math.min(this.bMinY[l], this.bMinY[rr]);
    this.bMaxX[node] = Math.max(this.bMaxX[l], this.bMaxX[rr]);
    this.bMaxY[node] = Math.max(this.bMaxY[l], this.bMaxY[rr]);
    return node;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    if (this.nodeCount === 0 || minX > maxX || minY > maxY) return out;
    const { x, y, r } = this.world;
    const { idx, left, right, start, end, bMinX, bMinY, bMaxX, bMaxY } = this;
    const stack = this.stack;
    stack.length = 0;
    stack.push(0);
    while (stack.length > 0) {
      const node = stack.pop() as number;
      if (bMinX[node] > maxX || bMaxX[node] < minX || bMinY[node] > maxY || bMaxY[node] < minY) continue;
      if (left[node] < 0) {
        for (let k = start[node]; k < end[node]; k++) {
          const i = idx[k];
          const xi = x[i];
          const yi = y[i];
          const px = xi < minX ? minX : xi > maxX ? maxX : xi;
          const py = yi < minY ? minY : yi > maxY ? maxY : yi;
          const dx = xi - px;
          const dy = yi - py;
          if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
        }
      } else {
        stack.push(left[node], right[node]);
      }
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    if (this.nodeCount === 0) return out;
    const { x, y, r } = this.world;
    const { idx, left, right, start, end, bMinX, bMinY, bMaxX, bMaxY } = this;
    const stack = this.stack;
    stack.length = 0;
    stack.push(0);
    const r2 = radius * radius;
    while (stack.length > 0) {
      const node = stack.pop() as number;
      const dx0 = qx < bMinX[node] ? bMinX[node] - qx : qx > bMaxX[node] ? qx - bMaxX[node] : 0;
      const dy0 = qy < bMinY[node] ? bMinY[node] - qy : qy > bMaxY[node] ? qy - bMaxY[node] : 0;
      if (dx0 * dx0 + dy0 * dy0 > r2) continue;
      if (left[node] < 0) {
        for (let k = start[node]; k < end[node]; k++) {
          const i = idx[k];
          const dx = x[i] - qx;
          const dy = y[i] - qy;
          const rr = r[i] + radius;
          if (dx * dx + dy * dy <= rr * rr) out.push(i);
        }
      } else {
        stack.push(left[node], right[node]);
      }
    }
    return out;
  }

  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, this.world.count)));
    if (heap.full) return heap.drainSorted(out);
    this.knn(0, px, py);
    return heap.drainSorted(out);
  }

  /**
   * Descente du côté du point d'abord ; l'autre côté n'est visité que si le
   * plan de coupe est plus proche que le k-ième candidat courant.
   */
  private knn(node: number, px: number, py: number): void {
    const heap = this.heap;
    if (this.left[node] < 0) {
      const { x, y } = this.world;
      const idx = this.idx;
      for (let k = this.start[node]; k < this.end[node]; k++) {
        const i = idx[k];
        const dx = x[i] - px;
        const dy = y[i] - py;
        heap.offer(dx * dx + dy * dy, i);
      }
      return;
    }
    const diff = (this.axis[node] === 0 ? px : py) - this.split[node];
    const near = diff < 0 ? this.left[node] : this.right[node];
    const far = diff < 0 ? this.right[node] : this.left[node];
    this.knn(near, px, py);
    if (diff * diff <= heap.worst()) this.knn(far, px, py);
  }

  /**
   * Auto-jointure de l'arbre : on cherche les paires de feuilles dont les
   * boîtes se chevauchent, en descendant simultanément dans deux sous-arbres.
   * Chaque paire d'objets appartient à un unique couple de feuilles, elle
   * n'est donc testée qu'une fois.
   */
  collisions(out: number[]): number[] {
    out.length = 0;
    if (this.nodeCount > 0) this.selfJoin(0, out);
    return out;
  }

  private selfJoin(node: number, out: number[]): void {
    if (this.left[node] < 0) {
      const { x, y, r } = this.world;
      const idx = this.idx;
      const e = this.end[node];
      for (let a = this.start[node]; a < e; a++) {
        const i = idx[a];
        for (let b = a + 1; b < e; b++) {
          const j = idx[b];
          const dx = x[i] - x[j];
          const dy = y[i] - y[j];
          const rr = r[i] + r[j];
          if (dx * dx + dy * dy <= rr * rr) {
            if (i < j) out.push(i, j);
            else out.push(j, i);
          }
        }
      }
      return;
    }
    this.selfJoin(this.left[node], out);
    this.selfJoin(this.right[node], out);
    this.crossJoin(this.left[node], this.right[node], out);
  }

  private crossJoin(a: number, b: number, out: number[]): void {
    const { bMinX, bMinY, bMaxX, bMaxY, left, right } = this;
    if (bMinX[a] > bMaxX[b] || bMinX[b] > bMaxX[a] || bMinY[a] > bMaxY[b] || bMinY[b] > bMaxY[a]) return;
    const leafA = left[a] < 0;
    const leafB = left[b] < 0;
    if (leafA && leafB) {
      const { x, y, r } = this.world;
      const idx = this.idx;
      for (let p = this.start[a]; p < this.end[a]; p++) {
        const i = idx[p];
        const xi = x[i];
        const yi = y[i];
        const ri = r[i];
        for (let q = this.start[b]; q < this.end[b]; q++) {
          const j = idx[q];
          const dx = xi - x[j];
          const dy = yi - y[j];
          const rr = ri + r[j];
          if (dx * dx + dy * dy <= rr * rr) {
            if (i < j) out.push(i, j);
            else out.push(j, i);
          }
        }
      }
      return;
    }
    // On descend dans le sous-arbre le plus gros.
    if (leafA || (!leafB && this.end[b] - this.start[b] > this.end[a] - this.start[a])) {
      this.crossJoin(a, left[b], out);
      this.crossJoin(a, right[b], out);
    } else {
      this.crossJoin(left[a], b, out);
      this.crossJoin(right[a], b, out);
    }
  }

  memoryBytes(): number {
    // Tableaux de nœuds dimensionnés au nombre de nœuds utilisés.
    const perNode = 4 * 4 + 1 + 8 + 4 * 8;
    return this.idx.byteLength + this.nodeCount * perNode;
  }

  debugDraw(sink: DebugSink): void {
    if (this.nodeCount === 0) return;
    const w = this.world;
    const visit = (node: number, x0: number, y0: number, x1: number, y1: number, depth: number): void => {
      if (this.left[node] < 0) return;
      const s = this.split[node];
      if (this.axis[node] === 0) {
        sink.line(s, y0, s, y1, depth);
        visit(this.left[node], x0, y0, s, y1, depth + 1);
        visit(this.right[node], s, y0, x1, y1, depth + 1);
      } else {
        sink.line(x0, s, x1, s, depth);
        visit(this.left[node], x0, y0, x1, s, depth + 1);
        visit(this.right[node], x0, s, x1, y1, depth + 1);
      }
    };
    visit(0, 0, 0, w.width, w.height, 0);
  }

  stats(): { nodes: number; depth: number } {
    const depthOf = (node: number): number =>
      this.left[node] < 0 ? 0 : 1 + Math.max(depthOf(this.left[node]), depthOf(this.right[node]));
    return { nodes: this.nodeCount, depth: this.nodeCount > 0 ? depthOf(0) : 0 };
  }
}
