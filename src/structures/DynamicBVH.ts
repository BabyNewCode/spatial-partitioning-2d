/**
 * BVH dynamique : arbre binaire de boîtes englobantes (AABB tree), sur le
 * modèle du b2DynamicTree de Box2D (E. Catto).
 *
 * Chaque feuille porte un objet et une boîte « élargie » (fat AABB) : la
 * boîte exacte agrandie d'une marge et étirée dans le sens de la vitesse.
 * Tant que l'objet reste dans sa boîte élargie, la mise à jour ne coûte rien ;
 * sinon la feuille est retirée puis réinsérée.
 *
 * Insertion : descente depuis la racine en choisissant à chaque nœud le
 * côté qui augmente le moins le périmètre total (heuristique de surface,
 * le périmètre jouant en 2D le rôle de l'aire en 3D). Après chaque
 * insertion ou retrait, des rotations de type AVL rééquilibrent l'arbre.
 *
 * Complexités (n objets, hauteur h = O(log n) grâce aux rotations,
 * m résultats) :
 *  - construction par insertions successives : O(n log n) ;
 *  - mise à jour d'un objet : O(1) s'il reste dans sa boîte élargie,
 *    O(log n) sinon (retrait + réinsertion) ;
 *  - requête de zone : O(log n + m) en pratique, O(n) au pire ;
 *  - kNN (profondeur, plus proche d'abord) : O(k log n) en pratique ;
 *  - collisions (auto-jointure) : O(n log n + paires) en pratique ;
 *  - mémoire : O(n), 2n - 1 nœuds.
 */
import { KnnHeap } from '../core/heaps.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export interface BvhOptions {
  /** Marge ajoutée autour de chaque boîte, en fraction du rayon moyen. */
  marginFactor?: number;
  /** Nombre de pas de simulation anticipés dans le sens de la vitesse. */
  predictSteps?: number;
}

const NULL = -1;

export class DynamicBVH implements SpatialIndex {
  readonly id = 'bvh';
  readonly label = 'BVH dynamique';

  private world!: World;
  private readonly marginFactor: number;
  private readonly predictSteps: number;
  private margin = 0;

  // Nœuds en structure de tableaux, agrandis par doublement.
  private capacity = 0;
  private minX = new Float64Array(0);
  private minY = new Float64Array(0);
  private maxX = new Float64Array(0);
  private maxY = new Float64Array(0);
  private parent = new Int32Array(0);
  private child1 = new Int32Array(0);
  private child2 = new Int32Array(0);
  private height = new Int32Array(0);
  /** Objet porté par une feuille, -1 pour un nœud interne. */
  private object = new Int32Array(0);
  private root = NULL;
  private freeList = NULL;
  private nodeCount = 0;
  /** Feuille de chaque objet. */
  private leafOf = new Int32Array(0);

  private heap = new KnnHeap();
  private dists: number[] = [];
  private stack: number[] = [];
  /** Nombre de réinsertions lors de la dernière mise à jour (statistique). */
  lastReinserts = 0;

  constructor(options: BvhOptions = {}) {
    this.marginFactor = options.marginFactor ?? 0.5;
    this.predictSteps = options.predictSteps ?? 2;
  }

  build(world: World): void {
    this.world = world;
    this.margin = this.marginFactor * world.meanRadius;
    const n = world.count;
    this.capacity = 0;
    this.freeList = NULL;
    this.grow(Math.max(16, 2 * n));
    this.root = NULL;
    this.nodeCount = 0;
    this.leafOf = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const leaf = this.allocate();
      this.object[leaf] = i;
      this.leafOf[i] = leaf;
      this.setFatBox(leaf, i);
      this.insertLeaf(leaf);
    }
  }

  // ---------------------------------------------------------------- nœuds

  private grow(newCapacity: number): void {
    const old = this.capacity;
    const copyF = (a: Float64Array): Float64Array<ArrayBuffer> => {
      const b = new Float64Array(newCapacity);
      b.set(a.subarray(0, old));
      return b;
    };
    const copyI = (a: Int32Array): Int32Array<ArrayBuffer> => {
      const b = new Int32Array(newCapacity);
      b.set(a.subarray(0, old));
      return b;
    };
    this.minX = copyF(this.minX);
    this.minY = copyF(this.minY);
    this.maxX = copyF(this.maxX);
    this.maxY = copyF(this.maxY);
    this.parent = copyI(this.parent);
    this.child1 = copyI(this.child1);
    this.child2 = copyI(this.child2);
    this.height = copyI(this.height);
    this.object = copyI(this.object);
    // Les nouveaux nœuds rejoignent la liste libre (chaînée par `parent`).
    for (let k = newCapacity - 1; k >= old; k--) {
      this.parent[k] = this.freeList;
      this.height[k] = -1;
      this.freeList = k;
    }
    this.capacity = newCapacity;
  }

  private allocate(): number {
    if (this.freeList === NULL) this.grow(this.capacity * 2);
    const node = this.freeList;
    this.freeList = this.parent[node];
    this.parent[node] = NULL;
    this.child1[node] = NULL;
    this.child2[node] = NULL;
    this.height[node] = 0;
    this.object[node] = NULL;
    this.nodeCount++;
    return node;
  }

  private release(node: number): void {
    this.parent[node] = this.freeList;
    this.height[node] = -1;
    this.freeList = node;
    this.nodeCount--;
  }

  private isLeaf(node: number): boolean {
    return this.child1[node] === NULL;
  }

  private perimeter(node: number): number {
    return 2 * (this.maxX[node] - this.minX[node] + this.maxY[node] - this.minY[node]);
  }

  /** Boîte élargie de l'objet i : marge + anticipation du déplacement. */
  private setFatBox(leaf: number, i: number): void {
    const { x, y, r, vx, vy } = this.world;
    const m = this.margin;
    let x0 = x[i] - r[i] - m;
    let y0 = y[i] - r[i] - m;
    let x1 = x[i] + r[i] + m;
    let y1 = y[i] + r[i] + m;
    const dx = vx[i] * this.predictSteps;
    const dy = vy[i] * this.predictSteps;
    if (dx < 0) x0 += dx;
    else x1 += dx;
    if (dy < 0) y0 += dy;
    else y1 += dy;
    this.minX[leaf] = x0;
    this.minY[leaf] = y0;
    this.maxX[leaf] = x1;
    this.maxY[leaf] = y1;
  }

  private refit(node: number): void {
    const a = this.child1[node];
    const b = this.child2[node];
    this.minX[node] = Math.min(this.minX[a], this.minX[b]);
    this.minY[node] = Math.min(this.minY[a], this.minY[b]);
    this.maxX[node] = Math.max(this.maxX[a], this.maxX[b]);
    this.maxY[node] = Math.max(this.maxY[a], this.maxY[b]);
    this.height[node] = 1 + Math.max(this.height[a], this.height[b]);
  }

  // -------------------------------------------------- insertion / retrait

  /**
   * Surcoût de périmètre si la nouvelle boîte descend dans le nœud c : le
   * périmètre de l'union pour une feuille (on créera un parent), la seule
   * augmentation de périmètre pour un nœud interne.
   */
  private descentCost(c: number, lx0: number, ly0: number, lx1: number, ly1: number): number {
    const p =
      2 *
      (Math.max(this.maxX[c], lx1) - Math.min(this.minX[c], lx0) +
        Math.max(this.maxY[c], ly1) - Math.min(this.minY[c], ly0));
    return this.child1[c] === NULL ? p : p - this.perimeter(c);
  }

  private insertLeaf(leaf: number): void {
    if (this.root === NULL) {
      this.root = leaf;
      this.parent[leaf] = NULL;
      return;
    }
    const { minX, minY, maxX, maxY } = this;
    const lx0 = minX[leaf];
    const ly0 = minY[leaf];
    const lx1 = maxX[leaf];
    const ly1 = maxY[leaf];

    // Choix du frère par descente gloutonne (heuristique de Box2D).
    let index = this.root;
    while (!this.isLeaf(index)) {
      const c1 = this.child1[index];
      const c2 = this.child2[index];
      const area = this.perimeter(index);
      const combined =
        2 *
        (Math.max(maxX[index], lx1) - Math.min(minX[index], lx0) +
          Math.max(maxY[index], ly1) - Math.min(minY[index], ly0));
      // Coût de créer ici un nouveau parent pour la feuille et ce nœud.
      const cost = 2 * combined;
      // Coût minimal reporté sur les enfants si l'on descend.
      const inheritance = 2 * (combined - area);
      const cost1 = this.descentCost(c1, lx0, ly0, lx1, ly1) + inheritance;
      const cost2 = this.descentCost(c2, lx0, ly0, lx1, ly1) + inheritance;
      if (cost < cost1 && cost < cost2) break;
      index = cost1 < cost2 ? c1 : c2;
    }
    const sibling = index;

    // Nouveau parent commun à la feuille et à son frère.
    const oldParent = this.parent[sibling];
    const newParent = this.allocate();
    this.parent[newParent] = oldParent;
    this.child1[newParent] = sibling;
    this.child2[newParent] = leaf;
    this.parent[sibling] = newParent;
    this.parent[leaf] = newParent;
    this.refit(newParent);
    if (oldParent !== NULL) {
      if (this.child1[oldParent] === sibling) this.child1[oldParent] = newParent;
      else this.child2[oldParent] = newParent;
    } else {
      this.root = newParent;
    }

    // Remontée : rééquilibrage et recalcul des boîtes.
    this.fixUpwards(this.parent[leaf]);
  }

  private removeLeaf(leaf: number): void {
    if (leaf === this.root) {
      this.root = NULL;
      return;
    }
    const p = this.parent[leaf];
    const gp = this.parent[p];
    const sibling = this.child1[p] === leaf ? this.child2[p] : this.child1[p];
    if (gp !== NULL) {
      if (this.child1[gp] === p) this.child1[gp] = sibling;
      else this.child2[gp] = sibling;
      this.parent[sibling] = gp;
      this.release(p);
      this.fixUpwards(gp);
    } else {
      this.root = sibling;
      this.parent[sibling] = NULL;
      this.release(p);
    }
  }

  private fixUpwards(start: number): void {
    let index = start;
    while (index !== NULL) {
      index = this.balance(index);
      this.refit(index);
      index = this.parent[index];
    }
  }

  /**
   * Rotation si les deux sous-arbres de A diffèrent de plus d'un niveau.
   * Renvoie la nouvelle racine du sous-arbre (portage de b2DynamicTree::Balance).
   */
  private balance(iA: number): number {
    if (this.isLeaf(iA) || this.height[iA] < 2) return iA;
    const iB = this.child1[iA];
    const iC = this.child2[iA];
    const bal = this.height[iC] - this.height[iB];

    if (bal > 1) {
      // C remonte.
      const iF = this.child1[iC];
      const iG = this.child2[iC];
      this.child1[iC] = iA;
      this.parent[iC] = this.parent[iA];
      this.parent[iA] = iC;
      this.replaceChild(this.parent[iC], iA, iC);
      if (this.height[iF] > this.height[iG]) {
        this.child2[iC] = iF;
        this.child2[iA] = iG;
        this.parent[iG] = iA;
      } else {
        this.child2[iC] = iG;
        this.child2[iA] = iF;
        this.parent[iF] = iA;
      }
      this.refit(iA);
      this.refit(iC);
      return iC;
    }
    if (bal < -1) {
      // B remonte.
      const iD = this.child1[iB];
      const iE = this.child2[iB];
      this.child1[iB] = iA;
      this.parent[iB] = this.parent[iA];
      this.parent[iA] = iB;
      this.replaceChild(this.parent[iB], iA, iB);
      if (this.height[iD] > this.height[iE]) {
        this.child2[iB] = iD;
        this.child1[iA] = iE;
        this.parent[iE] = iA;
      } else {
        this.child2[iB] = iE;
        this.child1[iA] = iD;
        this.parent[iD] = iA;
      }
      this.refit(iA);
      this.refit(iB);
      return iB;
    }
    return iA;
  }

  private replaceChild(p: number, oldChild: number, newChild: number): void {
    if (p === NULL) {
      this.root = newChild;
    } else if (this.child1[p] === oldChild) {
      this.child1[p] = newChild;
    } else {
      this.child2[p] = newChild;
    }
  }

  update(): void {
    const { x, y, r, moved, movedCount } = this.world;
    const { minX, minY, maxX, maxY } = this;
    let reinserts = 0;
    for (let m = 0; m < movedCount; m++) {
      const i = moved[m];
      const leaf = this.leafOf[i];
      // Toujours contenu dans la boîte élargie : rien à faire.
      if (
        x[i] - r[i] >= minX[leaf] && y[i] - r[i] >= minY[leaf] &&
        x[i] + r[i] <= maxX[leaf] && y[i] + r[i] <= maxY[leaf]
      ) continue;
      this.removeLeaf(leaf);
      this.setFatBox(leaf, i);
      this.insertLeaf(leaf);
      reinserts++;
    }
    this.lastReinserts = reinserts;
  }

  // -------------------------------------------------------------- requêtes

  queryRect(qx0: number, qy0: number, qx1: number, qy1: number, out: number[]): number[] {
    out.length = 0;
    if (this.root === NULL || qx0 > qx1 || qy0 > qy1) return out;
    const { x, y, r } = this.world;
    const { minX, minY, maxX, maxY, child1, child2, object } = this;
    const stack = this.stack;
    stack.length = 0;
    stack.push(this.root);
    while (stack.length > 0) {
      const node = stack.pop() as number;
      if (minX[node] > qx1 || maxX[node] < qx0 || minY[node] > qy1 || maxY[node] < qy0) continue;
      if (child1[node] === NULL) {
        const i = object[node];
        const xi = x[i];
        const yi = y[i];
        const px = xi < qx0 ? qx0 : xi > qx1 ? qx1 : xi;
        const py = yi < qy0 ? qy0 : yi > qy1 ? qy1 : yi;
        const dx = xi - px;
        const dy = yi - py;
        if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
      } else {
        stack.push(child1[node], child2[node]);
      }
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    if (this.root === NULL) return out;
    const { x, y, r } = this.world;
    const { minX, minY, maxX, maxY, child1, child2, object } = this;
    const stack = this.stack;
    stack.length = 0;
    stack.push(this.root);
    const r2 = radius * radius;
    while (stack.length > 0) {
      const node = stack.pop() as number;
      const dx0 = qx < minX[node] ? minX[node] - qx : qx > maxX[node] ? qx - maxX[node] : 0;
      const dy0 = qy < minY[node] ? minY[node] - qy : qy > maxY[node] ? qy - maxY[node] : 0;
      if (dx0 * dx0 + dy0 * dy0 > r2) continue;
      if (child1[node] === NULL) {
        const i = object[node];
        const dx = x[i] - qx;
        const dy = y[i] - qy;
        const rr = r[i] + radius;
        if (dx * dx + dy * dy <= rr * rr) out.push(i);
      } else {
        stack.push(child1[node], child2[node]);
      }
    }
    return out;
  }

  /**
   * Parcours en profondeur, enfant le plus proche d'abord, avec la distance
   * point-boîte comme borne inférieure (le centre d'un objet est dans sa
   * boîte). Plus économe qu'une file de priorité sur un arbre binaire dont
   * chaque feuille ne porte qu'un objet.
   */
  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, this.world.count)));
    if (heap.full || this.root === NULL) return heap.drainSorted(out);
    const { x, y } = this.world;
    const { minX, minY, maxX, maxY, child1, child2, object } = this;
    const stack = this.stack;
    const dists = this.dists;
    stack.length = 0;
    dists.length = 0;
    stack.push(this.root);
    dists.push(0);
    while (stack.length > 0) {
      const node = stack.pop() as number;
      const dNode = dists.pop() as number;
      if (dNode > heap.worst()) continue;
      if (child1[node] === NULL) {
        const i = object[node];
        const dx = x[i] - px;
        const dy = y[i] - py;
        heap.offer(dx * dx + dy * dy, i);
        continue;
      }
      const a = child1[node];
      const b = child2[node];
      let ax = px < minX[a] ? minX[a] - px : px > maxX[a] ? px - maxX[a] : 0;
      let ay = py < minY[a] ? minY[a] - py : py > maxY[a] ? py - maxY[a] : 0;
      const da = ax * ax + ay * ay;
      ax = px < minX[b] ? minX[b] - px : px > maxX[b] ? px - maxX[b] : 0;
      ay = py < minY[b] ? minY[b] - py : py > maxY[b] ? py - maxY[b] : 0;
      const db = ax * ax + ay * ay;
      // Le plus proche est empilé en dernier pour être dépilé en premier.
      if (da <= db) {
        stack.push(b, a);
        dists.push(db, da);
      } else {
        stack.push(a, b);
        dists.push(da, db);
      }
    }
    return heap.drainSorted(out);
  }

  collisions(out: number[]): number[] {
    out.length = 0;
    if (this.root !== NULL) this.selfJoin(this.root, out);
    return out;
  }

  private selfJoin(node: number, out: number[]): void {
    if (this.child1[node] === NULL) return;
    this.selfJoin(this.child1[node], out);
    this.selfJoin(this.child2[node], out);
    this.crossJoin(this.child1[node], this.child2[node], out);
  }

  private crossJoin(a: number, b: number, out: number[]): void {
    const { minX, minY, maxX, maxY, child1, child2, height } = this;
    if (minX[a] > maxX[b] || minX[b] > maxX[a] || minY[a] > maxY[b] || minY[b] > maxY[a]) return;
    const leafA = child1[a] === NULL;
    const leafB = child1[b] === NULL;
    if (leafA && leafB) {
      const { x, y, r } = this.world;
      const i = this.object[a];
      const j = this.object[b];
      const dx = x[i] - x[j];
      const dy = y[i] - y[j];
      const rr = r[i] + r[j];
      if (dx * dx + dy * dy <= rr * rr) {
        if (i < j) out.push(i, j);
        else out.push(j, i);
      }
      return;
    }
    if (leafA || (!leafB && height[b] > height[a])) {
      this.crossJoin(a, child1[b], out);
      this.crossJoin(a, child2[b], out);
    } else {
      this.crossJoin(child1[a], b, out);
      this.crossJoin(child2[a], b, out);
    }
  }

  memoryBytes(): number {
    // Tableaux de nœuds (capacité allouée, liste libre comprise) + leafOf.
    const perNode = 4 * 8 + 5 * 4;
    return this.capacity * perNode + this.leafOf.byteLength;
  }

  debugDraw(sink: DebugSink): void {
    if (this.root === NULL) return;
    const visit = (node: number, depth: number): void => {
      if (this.child1[node] === NULL) return;
      sink.box(this.minX[node], this.minY[node], this.maxX[node], this.maxY[node], depth);
      visit(this.child1[node], depth + 1);
      visit(this.child2[node], depth + 1);
    };
    visit(this.root, 0);
  }

  stats(): { nodes: number; height: number } {
    return { nodes: this.nodeCount, height: this.root === NULL ? 0 : this.height[this.root] };
  }

  /** Vérifie les invariants (utilisé par les tests). Lève une erreur sinon. */
  validate(): void {
    if (this.root === NULL) {
      if (this.world.count !== 0) throw new Error('arbre vide');
      return;
    }
    let leaves = 0;
    const check = (node: number): number => {
      if (this.child1[node] === NULL) {
        leaves++;
        if (this.leafOf[this.object[node]] !== node) throw new Error('leafOf incohérent');
        return 0;
      }
      const a = this.child1[node];
      const b = this.child2[node];
      if (this.parent[a] !== node || this.parent[b] !== node) throw new Error('lien parent incohérent');
      for (const c of [a, b]) {
        if (
          this.minX[c] < this.minX[node] || this.minY[c] < this.minY[node] ||
          this.maxX[c] > this.maxX[node] || this.maxY[c] > this.maxY[node]
        ) throw new Error('boîte enfant non contenue');
      }
      const h = 1 + Math.max(check(a), check(b));
      if (h !== this.height[node]) throw new Error('hauteur incohérente');
      return h;
    };
    check(this.root);
    if (leaves !== this.world.count) throw new Error('nombre de feuilles incorrect');
  }
}
