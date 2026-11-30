/**
 * Grille uniforme bornée.
 *
 * Le monde est découpé en cellules carrées de côté `cellSize`, rangées dans
 * un tableau dense cols x rows. Chaque objet est inscrit dans toutes les
 * cellules que recouvre sa boîte englobante : un grand objet occupe donc
 * beaucoup de cellules, c'est la faiblesse connue de la grille face à des
 * tailles très hétérogènes.
 *
 * Complexités (n objets, c cellules, s cellules occupées par objet en
 * moyenne, densité locale ρ par cellule, m résultats) :
 *  - construction : O(c + n·s) ;
 *  - mise à jour d'un objet : O(s) s'il change de cellule, O(1) sinon ;
 *  - requête de zone d'aire A : O(A / cellSize² + candidats) ;
 *  - kNN : recherche par anneaux, O(k / ρ) cellules en répartition uniforme ;
 *  - collisions : O(n·s·ρ) ≈ O(n) si la taille de cellule est adaptée,
 *    O(n²) au pire si tout tombe dans une même cellule ;
 *  - mémoire : O(c + n·s), y compris les cellules vides.
 */
import { KnnHeap, VisitMarker } from '../core/heaps.ts';
import { jsArrayBytes } from '../core/memory.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export interface GridOptions {
  /** Côté d'une cellule. Par défaut : voir defaultCellSize. */
  cellSize?: number;
}

/**
 * Taille de cellule par défaut : deux fois le plus grand de (diamètre moyen,
 * espacement moyen sqrt(aire / n)), soit environ 4 objets par cellule à
 * densité moyenne. Le balayage de bench/cellSize.ts place l'optimum entre 3
 * et 4 diamètres moyens pour nos scènes ; cette règle y tombe.
 */
export function defaultCellSize(world: World): number {
  const spacing = Math.sqrt((world.width * world.height) / Math.max(1, world.count));
  return Math.max(2 * Math.max(2 * world.meanRadius, spacing), 1e-6);
}

export class UniformGrid implements SpatialIndex {
  readonly id = 'grid';
  readonly label = 'Grille uniforme';

  private world!: World;
  private cellSize = 1;
  private inv = 1;
  private cols = 1;
  private rows = 1;
  /** Cellules : tableau d'identifiants, créé à la première insertion. */
  private cells: (number[] | undefined)[] = [];
  /** Plage de cellules occupée par chaque objet (bornes incluses). */
  private c0x = new Int32Array(0);
  private c0y = new Int32Array(0);
  private c1x = new Int32Array(0);
  private c1y = new Int32Array(0);
  private marker = new VisitMarker();
  private heap = new KnnHeap();

  private readonly options: GridOptions;

  constructor(options: GridOptions = {}) {
    this.options = options;
  }

  build(world: World): void {
    this.world = world;
    this.cellSize = this.options.cellSize ?? defaultCellSize(world);
    this.inv = 1 / this.cellSize;
    this.cols = Math.max(1, Math.ceil(world.width * this.inv));
    this.rows = Math.max(1, Math.ceil(world.height * this.inv));
    this.cells = new Array(this.cols * this.rows);
    const n = world.count;
    this.c0x = new Int32Array(n);
    this.c0y = new Int32Array(n);
    this.c1x = new Int32Array(n);
    this.c1y = new Int32Array(n);
    this.marker.ensure(n);
    const { x, y, r } = world;
    for (let i = 0; i < n; i++) {
      this.c0x[i] = this.cellX(x[i] - r[i]);
      this.c0y[i] = this.cellY(y[i] - r[i]);
      this.c1x[i] = this.cellX(x[i] + r[i]);
      this.c1y[i] = this.cellY(y[i] + r[i]);
      this.insertCells(i);
    }
  }

  /** Colonne contenant l'abscisse x, ramenée dans la grille. */
  private cellX(x: number): number {
    const c = Math.floor(x * this.inv);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  private cellY(y: number): number {
    const c = Math.floor(y * this.inv);
    return c < 0 ? 0 : c >= this.rows ? this.rows - 1 : c;
  }

  private insertCells(i: number): void {
    const cells = this.cells;
    const cols = this.cols;
    for (let cy = this.c0y[i]; cy <= this.c1y[i]; cy++) {
      for (let cx = this.c0x[i]; cx <= this.c1x[i]; cx++) {
        const idx = cy * cols + cx;
        const cell = cells[idx];
        if (cell === undefined) cells[idx] = [i];
        else cell.push(i);
      }
    }
  }

  private removeCells(i: number): void {
    const cells = this.cells;
    const cols = this.cols;
    for (let cy = this.c0y[i]; cy <= this.c1y[i]; cy++) {
      for (let cx = this.c0x[i]; cx <= this.c1x[i]; cx++) {
        const cell = cells[cy * cols + cx] as number[];
        // Retrait par échange avec le dernier élément : O(taille de la cellule).
        const k = cell.lastIndexOf(i);
        const last = cell.pop() as number;
        if (k < cell.length) cell[k] = last;
      }
    }
  }

  update(): void {
    const { x, y, r, moved, movedCount } = this.world;
    for (let m = 0; m < movedCount; m++) {
      const i = moved[m];
      const ax = this.cellX(x[i] - r[i]);
      const ay = this.cellY(y[i] - r[i]);
      const bx = this.cellX(x[i] + r[i]);
      const by = this.cellY(y[i] + r[i]);
      // Cas le plus fréquent : l'objet reste dans les mêmes cellules.
      if (ax === this.c0x[i] && ay === this.c0y[i] && bx === this.c1x[i] && by === this.c1y[i]) continue;
      this.removeCells(i);
      this.c0x[i] = ax;
      this.c0y[i] = ay;
      this.c1x[i] = bx;
      this.c1y[i] = by;
      this.insertCells(i);
    }
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0 || minX > maxX || minY > maxY) return out;
    const { x, y, r } = this.world;
    const marks = this.marker.array;
    const gen = this.marker.begin();
    const ax = this.cellX(minX);
    const ay = this.cellY(minY);
    const bx = this.cellX(maxX);
    const by = this.cellY(maxY);
    for (let cy = ay; cy <= by; cy++) {
      for (let cx = ax; cx <= bx; cx++) {
        const cell = this.cells[cy * this.cols + cx];
        if (cell === undefined) continue;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (marks[i] === gen) continue;
          marks[i] = gen;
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
    const marks = this.marker.array;
    const gen = this.marker.begin();
    // Un objet qui touche le cercle a sa boîte dans le carré englobant du cercle.
    const ax = this.cellX(qx - radius);
    const ay = this.cellY(qy - radius);
    const bx = this.cellX(qx + radius);
    const by = this.cellY(qy + radius);
    for (let cy = ay; cy <= by; cy++) {
      for (let cx = ax; cx <= bx; cx++) {
        const cell = this.cells[cy * this.cols + cx];
        if (cell === undefined) continue;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (marks[i] === gen) continue;
          marks[i] = gen;
          const dx = x[i] - qx;
          const dy = y[i] - qy;
          const rr = r[i] + radius;
          if (dx * dx + dy * dy <= rr * rr) out.push(i);
        }
      }
    }
    return out;
  }

  /**
   * Recherche par anneaux de cellules autour du point. Après l'anneau ρ,
   * tout objet non encore vu a son centre hors du bloc (2ρ+1)² déjà visité,
   * donc à une distance au moins égale à celle du point au bord de ce bloc :
   * on s'arrête dès que cette borne dépasse le k-ième meilleur candidat.
   */
  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const world = this.world;
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, world.count)));
    if (heap.full) return heap.drainSorted(out);
    const gen = this.marker.begin();
    const cs = this.cellSize;
    const pcx = this.cellX(px);
    const pcy = this.cellY(py);
    const cols = this.cols;
    const rows = this.rows;

    for (let ring = 0; ; ring++) {
      const x0 = pcx - ring;
      const x1 = pcx + ring;
      const y0 = pcy - ring;
      const y1 = pcy + ring;
      if (ring === 0) {
        this.knnCell(pcy * cols + pcx, px, py, gen);
      } else {
        const cx0 = Math.max(0, x0);
        const cx1 = Math.min(cols - 1, x1);
        if (y0 >= 0) for (let cx = cx0; cx <= cx1; cx++) this.knnCell(y0 * cols + cx, px, py, gen);
        if (y1 < rows) for (let cx = cx0; cx <= cx1; cx++) this.knnCell(y1 * cols + cx, px, py, gen);
        const cy0 = Math.max(0, y0 + 1);
        const cy1 = Math.min(rows - 1, y1 - 1);
        if (x0 >= 0) for (let cy = cy0; cy <= cy1; cy++) this.knnCell(cy * cols + x0, px, py, gen);
        if (x1 < cols) for (let cy = cy0; cy <= cy1; cy++) this.knnCell(cy * cols + x1, px, py, gen);
      }
      // Distance du point à la partie non visitée de la grille.
      let bound = Infinity;
      if (x0 > 0) bound = Math.min(bound, px - x0 * cs);
      if (x1 < cols - 1) bound = Math.min(bound, (x1 + 1) * cs - px);
      if (y0 > 0) bound = Math.min(bound, py - y0 * cs);
      if (y1 < rows - 1) bound = Math.min(bound, (y1 + 1) * cs - py);
      if (bound === Infinity) break; // Toute la grille a été visitée.
      if (heap.full && bound > 0 && bound * bound > heap.worst()) break;
    }
    return heap.drainSorted(out);
  }

  /** Propose au tas les objets de la cellule idx non encore vus. */
  private knnCell(idx: number, px: number, py: number, gen: number): void {
    const cell = this.cells[idx];
    if (cell === undefined) return;
    const { x, y } = this.world;
    const marks = this.marker.array;
    for (let m = 0; m < cell.length; m++) {
      const i = cell[m];
      if (marks[i] === gen) continue;
      marks[i] = gen;
      const dx = x[i] - px;
      const dy = y[i] - py;
      this.heap.offer(dx * dx + dy * dy, i);
    }
  }

  /**
   * Une paire peut apparaître dans plusieurs cellules communes. Pour la
   * compter une seule fois, on ne la retient que dans la cellule qui contient
   * le coin inférieur de l'intersection de leurs boîtes (cellule « propriétaire »),
   * cellule qui appartient forcément aux deux plages. Pas de table de doublons.
   */
  collisions(out: number[]): number[] {
    out.length = 0;
    const { x, y, r } = this.world;
    const cells = this.cells;
    const cols = this.cols;
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      if (cell === undefined || cell.length < 2) continue;
      const cx = idx % cols;
      const cy = (idx - cx) / cols;
      for (let a = 0; a < cell.length - 1; a++) {
        const i = cell[a];
        const xi = x[i];
        const yi = y[i];
        const ri = r[i];
        for (let b = a + 1; b < cell.length; b++) {
          const j = cell[b];
          const dx = xi - x[j];
          const dy = yi - y[j];
          const rj = r[j];
          const rr = ri + rj;
          if (dx * dx + dy * dy > rr * rr) continue;
          const ox = Math.max(xi - ri, x[j] - rj);
          const oy = Math.max(yi - ri, y[j] - rj);
          if (this.cellX(ox) !== cx || this.cellY(oy) !== cy) continue;
          if (i < j) out.push(i, j);
          else out.push(j, i);
        }
      }
    }
    return out;
  }

  memoryBytes(): number {
    let bytes = jsArrayBytes(this.cells.length);
    for (const cell of this.cells) if (cell !== undefined) bytes += jsArrayBytes(cell.length);
    bytes += this.c0x.byteLength * 4 + this.marker.bytes;
    return bytes;
  }

  debugDraw(sink: DebugSink): void {
    const cs = this.cellSize;
    for (let idx = 0; idx < this.cells.length; idx++) {
      const cell = this.cells[idx];
      if (cell === undefined || cell.length === 0) continue;
      const cx = idx % this.cols;
      const cy = (idx - cx) / this.cols;
      sink.box(cx * cs, cy * cs, (cx + 1) * cs, (cy + 1) * cs, Math.min(cell.length, 8));
    }
  }

  /** Paramètres effectifs, pour les rapports de mesure. */
  get params(): { cellSize: number; cols: number; rows: number } {
    return { cellSize: this.cellSize, cols: this.cols, rows: this.rows };
  }
}
