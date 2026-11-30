/**
 * Spatial hashing, d'après Teschner et al. (2003).
 *
 * Même découpage en cellules que la grille, mais le monde n'est plus borné :
 * la cellule (i, j) est rangée dans le seau h(i, j) d'une table de hachage de
 * taille fixe (nombre premier), avec la fonction de l'article :
 *   h(i, j) = (i·73856093 xor j·19349663) mod T.
 * La mémoire dépend du nombre d'objets et non de l'étendue du monde ; en
 * contrepartie, deux cellules distinctes peuvent partager un seau. Chaque
 * entrée stocke donc (objet, i, j) pour distinguer les cellules d'un même seau.
 *
 * Complexités : identiques à la grille uniforme, plus le coût des collisions
 * de hachage (proportionnel au taux de remplissage n·s / T) ;
 * mémoire O(T + n·s), indépendante de la surface du monde.
 */
import { nextPrime } from '../core/geometry.ts';
import { KnnHeap, VisitMarker } from '../core/heaps.ts';
import { jsArrayBytes } from '../core/memory.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';
import { defaultCellSize } from './UniformGrid.ts';

export interface HashOptions {
  cellSize?: number;
  /** Nombre de seaux ; par défaut le premier nombre premier ≥ 2n. */
  tableSize?: number;
}

const P1 = 73856093;
const P2 = 19349663;

export class SpatialHash implements SpatialIndex {
  readonly id = 'hash';
  readonly label = 'Spatial hash';

  private world!: World;
  private cellSize = 1;
  private inv = 1;
  private tableSize = 1;
  /** Seaux : triplets à plat [objet, i, j, objet, i, j, ...]. */
  private buckets: (number[] | undefined)[] = [];
  private c0x = new Int32Array(0);
  private c0y = new Int32Array(0);
  private c1x = new Int32Array(0);
  private c1y = new Int32Array(0);
  /** Étendue des cellules occupées : sert de borne d'arrêt au kNN. */
  private occMinX = 0;
  private occMinY = 0;
  private occMaxX = -1;
  private occMaxY = -1;
  private marker = new VisitMarker();
  private heap = new KnnHeap();
  /** Tampon des objets d'une cellule (évite une allocation par cellule). */
  private found: number[] = [];

  private readonly options: HashOptions;

  constructor(options: HashOptions = {}) {
    this.options = options;
  }

  private hash(cx: number, cy: number): number {
    return ((Math.imul(cx, P1) ^ Math.imul(cy, P2)) >>> 0) % this.tableSize;
  }

  build(world: World): void {
    this.world = world;
    const n = world.count;
    this.cellSize = this.options.cellSize ?? defaultCellSize(world);
    this.inv = 1 / this.cellSize;
    this.tableSize = this.options.tableSize ?? nextPrime(Math.max(64, 2 * n));
    this.buckets = new Array(this.tableSize);
    this.c0x = new Int32Array(n);
    this.c0y = new Int32Array(n);
    this.c1x = new Int32Array(n);
    this.c1y = new Int32Array(n);
    this.marker.ensure(n);
    this.occMinX = this.occMinY = Infinity;
    this.occMaxX = this.occMaxY = -Infinity;
    const { x, y, r } = world;
    for (let i = 0; i < n; i++) {
      this.setRange(i, x[i], y[i], r[i]);
      this.insertCells(i);
    }
  }

  private setRange(i: number, x: number, y: number, r: number): void {
    const inv = this.inv;
    const ax = Math.floor((x - r) * inv);
    const ay = Math.floor((y - r) * inv);
    const bx = Math.floor((x + r) * inv);
    const by = Math.floor((y + r) * inv);
    this.c0x[i] = ax;
    this.c0y[i] = ay;
    this.c1x[i] = bx;
    this.c1y[i] = by;
    // L'étendue occupée ne fait que grandir entre deux reconstructions :
    // c'est une borne conservatrice, suffisante pour arrêter le kNN.
    if (ax < this.occMinX) this.occMinX = ax;
    if (ay < this.occMinY) this.occMinY = ay;
    if (bx > this.occMaxX) this.occMaxX = bx;
    if (by > this.occMaxY) this.occMaxY = by;
  }

  private insertCells(i: number): void {
    for (let cy = this.c0y[i]; cy <= this.c1y[i]; cy++) {
      for (let cx = this.c0x[i]; cx <= this.c1x[i]; cx++) {
        const h = this.hash(cx, cy);
        const bucket = this.buckets[h];
        if (bucket === undefined) this.buckets[h] = [i, cx, cy];
        else bucket.push(i, cx, cy);
      }
    }
  }

  private removeCells(i: number): void {
    for (let cy = this.c0y[i]; cy <= this.c1y[i]; cy++) {
      for (let cx = this.c0x[i]; cx <= this.c1x[i]; cx++) {
        const bucket = this.buckets[this.hash(cx, cy)] as number[];
        // Recherche du triplet (i, cx, cy) puis retrait par échange avec le dernier.
        let k = 0;
        while (bucket[k] !== i || bucket[k + 1] !== cx || bucket[k + 2] !== cy) k += 3;
        const last = bucket.length - 3;
        bucket[k] = bucket[last];
        bucket[k + 1] = bucket[last + 1];
        bucket[k + 2] = bucket[last + 2];
        bucket.length = last;
      }
    }
  }

  update(): void {
    const { x, y, r, moved, movedCount } = this.world;
    const inv = this.inv;
    for (let m = 0; m < movedCount; m++) {
      const i = moved[m];
      const ax = Math.floor((x[i] - r[i]) * inv);
      const ay = Math.floor((y[i] - r[i]) * inv);
      const bx = Math.floor((x[i] + r[i]) * inv);
      const by = Math.floor((y[i] + r[i]) * inv);
      if (ax === this.c0x[i] && ay === this.c0y[i] && bx === this.c1x[i] && by === this.c1y[i]) continue;
      this.removeCells(i);
      this.setRange(i, x[i], y[i], r[i]);
      this.insertCells(i);
    }
  }

  /**
   * Entrées de la cellule (cx, cy) : le seau est parcouru et les entrées
   * d'autres cellules tombées dans le même seau sont ignorées. Renvoie les
   * objets non encore marqués dans `found` (tampon réutilisé).
   */
  private cellObjects(cx: number, cy: number, gen: number): number {
    const found = this.found;
    found.length = 0;
    const bucket = this.buckets[this.hash(cx, cy)];
    if (bucket === undefined) return 0;
    const marks = this.marker.array;
    for (let k = 0; k < bucket.length; k += 3) {
      if (bucket[k + 1] !== cx || bucket[k + 2] !== cy) continue; // autre cellule, même seau
      const i = bucket[k];
      if (marks[i] === gen) continue;
      marks[i] = gen;
      found.push(i);
    }
    return found.length;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0 || minX > maxX || minY > maxY) return out;
    const { x, y, r } = this.world;
    const gen = this.marker.begin();
    const inv = this.inv;
    const found = this.found;
    // On restreint la plage aux cellules occupées (requêtes hors du monde).
    const ax = Math.max(Math.floor(minX * inv), this.occMinX);
    const ay = Math.max(Math.floor(minY * inv), this.occMinY);
    const bx = Math.min(Math.floor(maxX * inv), this.occMaxX);
    const by = Math.min(Math.floor(maxY * inv), this.occMaxY);
    for (let cy = ay; cy <= by; cy++) {
      for (let cx = ax; cx <= bx; cx++) {
        const m = this.cellObjects(cx, cy, gen);
        for (let k = 0; k < m; k++) {
          const i = found[k];
          const xi = x[i];
          const yi = y[i];
          const px = xi < minX ? minX : xi > maxX ? maxX : xi;
          const py = yi < minY ? minY : yi > maxY ? maxY : yi;
          const dx = xi - px;
          const dy = yi - py;
          if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
        }
      }
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0) return out;
    const { x, y, r } = this.world;
    const gen = this.marker.begin();
    const inv = this.inv;
    const found = this.found;
    const ax = Math.max(Math.floor((qx - radius) * inv), this.occMinX);
    const ay = Math.max(Math.floor((qy - radius) * inv), this.occMinY);
    const bx = Math.min(Math.floor((qx + radius) * inv), this.occMaxX);
    const by = Math.min(Math.floor((qy + radius) * inv), this.occMaxY);
    for (let cy = ay; cy <= by; cy++) {
      for (let cx = ax; cx <= bx; cx++) {
        const m = this.cellObjects(cx, cy, gen);
        for (let k = 0; k < m; k++) {
          const i = found[k];
          const dx = x[i] - qx;
          const dy = y[i] - qy;
          const rr = r[i] + radius;
          if (dx * dx + dy * dy <= rr * rr) out.push(i);
        }
      }
    }
    return out;
  }

  /** Propose au tas les objets de la cellule (cx, cy) si elle est dans l'étendue occupée. */
  private knnCell(cx: number, cy: number, px: number, py: number, gen: number): void {
    if (cx < this.occMinX || cx > this.occMaxX || cy < this.occMinY || cy > this.occMaxY) return;
    const m = this.cellObjects(cx, cy, gen);
    const { x, y } = this.world;
    const found = this.found;
    for (let k = 0; k < m; k++) {
      const i = found[k];
      const dx = x[i] - px;
      const dy = y[i] - py;
      this.heap.offer(dx * dx + dy * dy, i);
    }
  }

  /** Même recherche par anneaux que la grille, bornée par l'étendue occupée. */
  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const world = this.world;
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, world.count)));
    if (heap.full) return heap.drainSorted(out);
    const gen = this.marker.begin();
    const cs = this.cellSize;
    const pcx = Math.floor(px * this.inv);
    const pcy = Math.floor(py * this.inv);
    const { occMinX, occMinY, occMaxX, occMaxY } = this;
    for (let ring = 0; ; ring++) {
      const x0 = pcx - ring;
      const x1 = pcx + ring;
      const y0 = pcy - ring;
      const y1 = pcy + ring;
      if (ring === 0) {
        this.knnCell(pcx, pcy, px, py, gen);
      } else {
        const cx0 = Math.max(occMinX, x0);
        const cx1 = Math.min(occMaxX, x1);
        if (y0 >= occMinY) for (let cx = cx0; cx <= cx1; cx++) this.knnCell(cx, y0, px, py, gen);
        if (y1 <= occMaxY) for (let cx = cx0; cx <= cx1; cx++) this.knnCell(cx, y1, px, py, gen);
        const cy0 = Math.max(occMinY, y0 + 1);
        const cy1 = Math.min(occMaxY, y1 - 1);
        if (x0 >= occMinX) for (let cy = cy0; cy <= cy1; cy++) this.knnCell(x0, cy, px, py, gen);
        if (x1 <= occMaxX) for (let cy = cy0; cy <= cy1; cy++) this.knnCell(x1, cy, px, py, gen);
      }
      let bound = Infinity;
      if (x0 > occMinX) bound = Math.min(bound, px - x0 * cs);
      if (x1 < occMaxX) bound = Math.min(bound, (x1 + 1) * cs - px);
      if (y0 > occMinY) bound = Math.min(bound, py - y0 * cs);
      if (y1 < occMaxY) bound = Math.min(bound, (y1 + 1) * cs - py);
      if (bound === Infinity) break;
      if (heap.full && bound > 0 && bound * bound > heap.worst()) break;
    }
    return heap.drainSorted(out);
  }

  /** Paires testées seau par seau, uniquement entre entrées de la même cellule. */
  collisions(out: number[]): number[] {
    out.length = 0;
    const { x, y, r } = this.world;
    const inv = this.inv;
    for (const bucket of this.buckets) {
      if (bucket === undefined || bucket.length < 6) continue;
      for (let a = 0; a < bucket.length - 3; a += 3) {
        const i = bucket[a];
        const cx = bucket[a + 1];
        const cy = bucket[a + 2];
        const xi = x[i];
        const yi = y[i];
        const ri = r[i];
        for (let b = a + 3; b < bucket.length; b += 3) {
          if (bucket[b + 1] !== cx || bucket[b + 2] !== cy) continue;
          const j = bucket[b];
          const dx = xi - x[j];
          const dy = yi - y[j];
          const rj = r[j];
          const rr = ri + rj;
          if (dx * dx + dy * dy > rr * rr) continue;
          // Cellule propriétaire de la paire (voir UniformGrid.collisions).
          if (Math.floor(Math.max(xi - ri, x[j] - rj) * inv) !== cx) continue;
          if (Math.floor(Math.max(yi - ri, y[j] - rj) * inv) !== cy) continue;
          if (i < j) out.push(i, j);
          else out.push(j, i);
        }
      }
    }
    return out;
  }

  memoryBytes(): number {
    let bytes = jsArrayBytes(this.buckets.length);
    for (const b of this.buckets) if (b !== undefined) bytes += jsArrayBytes(b.length);
    return bytes + this.c0x.byteLength * 4 + this.marker.bytes;
  }

  debugDraw(sink: DebugSink): void {
    const cs = this.cellSize;
    for (const bucket of this.buckets) {
      if (bucket === undefined) continue;
      for (let k = 0; k < bucket.length; k += 3) {
        const cx = bucket[k + 1];
        const cy = bucket[k + 2];
        sink.box(cx * cs, cy * cs, (cx + 1) * cs, (cy + 1) * cs, 1);
      }
    }
  }

  get params(): { cellSize: number; tableSize: number } {
    return { cellSize: this.cellSize, tableSize: this.tableSize };
  }
}
