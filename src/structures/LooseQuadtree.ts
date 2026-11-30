/**
 * Quadtree « lâche » (loose quadtree), variante du quadtree de Finkel &
 * Bentley (1974) adaptée aux objets étendus.
 *
 * Problème du quadtree classique avec des objets qui ont une taille : un
 * petit objet posé sur une frontière ne tient dans aucun enfant et reste
 * bloqué près de la racine. Le quadtree lâche élargit la zone d'accueil de
 * chaque nœud d'un facteur L (ici 2) : un objet dont le centre est dans la
 * cellule « stricte » d'un nœud de demi-côté h y tient dès que r ≤ (L-1)·h.
 * La descente se décide donc uniquement par la position du centre et par la
 * taille de l'objet.
 *
 * Un nœud feuille se découpe en 4 quand il dépasse `capacity` objets ; un
 * sous-arbre est refusionné quand il retombe sous capacity/2 (hystérésis
 * pour éviter des découpages/fusions en boucle sur une scène mobile).
 *
 * Complexités (n objets, profondeur d = O(log n) pour une répartition
 * raisonnable, bornée par maxDepth ; m résultats) :
 *  - construction : O(n·d) ;
 *  - mise à jour d'un objet : O(1) s'il reste dans sa cellule, O(d) sinon ;
 *  - requête de zone : O(d + nœuds intersectés + m) ;
 *  - kNN (meilleur d'abord) : O((d + k) log n) en pratique ;
 *  - collisions : jointure des sous-arbres, O(n·d) en pratique, plus les
 *    paires en contact ;
 *  - mémoire : O(n) (nombre de nœuds proportionnel à n / capacity).
 */
import { KnnHeap, MinQueue } from '../core/heaps.ts';
import { jsArrayBytes, jsObjectBytes } from '../core/memory.ts';
import type { DebugSink, SpatialIndex } from '../core/SpatialIndex.ts';
import type { World } from '../core/World.ts';

export interface QuadtreeOptions {
  /** Nombre d'objets au-delà duquel une feuille se découpe. */
  capacity?: number;
  /** Profondeur maximale (protège contre les objets superposés). */
  maxDepth?: number;
  /** Facteur d'élargissement des cellules (2 = cellule lâche deux fois plus grande). */
  looseness?: number;
}

class QNode {
  /** Objets rangés dans ce nœud. */
  items: number[] = [];
  /** Enfants dans l'ordre (x<cx, y<cy), (x≥cx, y<cy), (x<cx, y≥cy), (x≥cx, y≥cy). */
  children: QNode[] | null = null;
  /** Nombre d'objets dans tout le sous-arbre. */
  count = 0;
  /**
   * Boîte réelle des disques du sous-arbre, recalculée au début de chaque
   * détection de collisions (plus serrée que la zone lâche).
   */
  bx0 = 0;
  by0 = 0;
  bx1 = 0;
  by1 = 0;

  readonly cx: number;
  readonly cy: number;
  /** Demi-côté de la cellule stricte. */
  readonly half: number;
  readonly depth: number;
  readonly parent: QNode | null;

  constructor(cx: number, cy: number, half: number, depth: number, parent: QNode | null) {
    this.cx = cx;
    this.cy = cy;
    this.half = half;
    this.depth = depth;
    this.parent = parent;
  }
}

export class LooseQuadtree implements SpatialIndex {
  readonly id = 'quadtree';
  readonly label = 'Quadtree lâche';

  private world!: World;
  private root!: QNode;
  private nodeOf: QNode[] = [];
  private readonly capacity: number;
  private readonly maxDepth: number;
  private readonly loose: number;
  private heap = new KnnHeap();
  private queue = new MinQueue<QNode>();
  private stack: QNode[] = [];
  /** Tampon partagé des listes de candidats filtrées (collisions). */
  private buffer: number[] = [];

  constructor(options: QuadtreeOptions = {}) {
    this.capacity = options.capacity ?? 8;
    this.maxDepth = options.maxDepth ?? 16;
    this.loose = options.looseness ?? 2;
  }

  build(world: World): void {
    this.world = world;
    const half = Math.max(world.width, world.height) / 2 || 1;
    this.root = new QNode(world.width / 2, world.height / 2, half, 0, null);
    this.nodeOf = new Array(world.count);
    for (let i = 0; i < world.count; i++) this.insert(i);
  }

  /** Un objet de rayon r peut-il descendre dans un enfant de `node` ? */
  private fitsInChild(node: QNode, r: number): boolean {
    return r <= (this.loose - 1) * node.half * 0.5;
  }

  private childFor(node: QNode, x: number, y: number): QNode {
    const children = node.children as QNode[];
    return children[(x >= node.cx ? 1 : 0) | (y >= node.cy ? 2 : 0)];
  }

  private insert(i: number): void {
    const { x, y, r } = this.world;
    const xi = x[i];
    const yi = y[i];
    const ri = r[i];
    let node = this.root;
    // Un centre hors de la racine (monde mal borné) reste à la racine, qui est
    // toujours visitée par les requêtes : le résultat reste correct.
    const inside = Math.abs(xi - node.cx) <= node.half && Math.abs(yi - node.cy) <= node.half;
    node.count++;
    if (inside) {
      while (node.children !== null && this.fitsInChild(node, ri)) {
        node = this.childFor(node, xi, yi);
        node.count++;
      }
    }
    node.items.push(i);
    this.nodeOf[i] = node;
    if (node.children === null && node.items.length > this.capacity && node.depth < this.maxDepth) {
      this.split(node);
    }
  }

  private split(node: QNode): void {
    const h = node.half / 2;
    const d = node.depth + 1;
    node.children = [
      new QNode(node.cx - h, node.cy - h, h, d, node),
      new QNode(node.cx + h, node.cy - h, h, d, node),
      new QNode(node.cx - h, node.cy + h, h, d, node),
      new QNode(node.cx + h, node.cy + h, h, d, node),
    ];
    const { x, y, r } = this.world;
    const items = node.items;
    node.items = [];
    const isRoot = node.parent === null;
    for (const i of items) {
      const outside = isRoot && (Math.abs(x[i] - node.cx) > node.half || Math.abs(y[i] - node.cy) > node.half);
      if (!outside && this.fitsInChild(node, r[i])) {
        const child = this.childFor(node, x[i], y[i]);
        child.items.push(i);
        child.count++;
        this.nodeOf[i] = child;
      } else {
        node.items.push(i);
      }
    }
    for (const child of node.children) {
      if (child.items.length > this.capacity && child.depth < this.maxDepth) this.split(child);
    }
  }

  private remove(i: number): void {
    const node = this.nodeOf[i];
    const items = node.items;
    const k = items.lastIndexOf(i);
    const last = items.pop() as number;
    if (k < items.length) items[k] = last;
    // Mise à jour des effectifs et repérage du plus haut ancêtre à refusionner.
    let target: QNode | null = null;
    for (let p: QNode | null = node; p !== null; p = p.parent) {
      p.count--;
      if (p.children !== null && p.count <= this.capacity >> 1) target = p;
    }
    if (target !== null) this.collapse(target);
  }

  /** Rapatrie tout le sous-arbre dans `node`, qui redevient une feuille. */
  private collapse(node: QNode): void {
    const gather = (n: QNode): void => {
      for (const c of n.children as QNode[]) {
        for (const i of c.items) {
          node.items.push(i);
          this.nodeOf[i] = node;
        }
        if (c.children !== null) gather(c);
      }
    };
    gather(node);
    node.children = null;
  }

  update(): void {
    const { x, y, r, moved, movedCount } = this.world;
    for (let m = 0; m < movedCount; m++) {
      const i = moved[m];
      const node = this.nodeOf[i];
      // Un objet rangé à la racine reste toujours valide : la racine est
      // visitée par toutes les requêtes, quelle que soit la position.
      if (node.parent === null) continue;
      // Ailleurs, l'objet reste valide tant que son centre est dans la
      // cellule stricte du nœud et que sa taille lui permet d'y être (le kNN
      // s'appuie sur la cellule stricte pour borner la distance des centres).
      if (
        Math.abs(x[i] - node.cx) <= node.half &&
        Math.abs(y[i] - node.cy) <= node.half &&
        this.fitsInChild(node.parent, r[i])
      ) continue;
      this.remove(i);
      this.insert(i);
    }
  }

  /** La zone lâche de `n` intersecte-t-elle le rectangle ? */
  private looseOverlapsRect(n: QNode, minX: number, minY: number, maxX: number, maxY: number): boolean {
    const lh = n.half * this.loose;
    return n.cx - lh <= maxX && n.cx + lh >= minX && n.cy - lh <= maxY && n.cy + lh >= minY;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0 || minX > maxX || minY > maxY) return out;
    const { x, y, r } = this.world;
    const stack = this.stack;
    stack.length = 0;
    stack.push(this.root);
    while (stack.length > 0) {
      const node = stack.pop() as QNode;
      const items = node.items;
      for (let k = 0; k < items.length; k++) {
        const i = items[k];
        const xi = x[i];
        const yi = y[i];
        const px = xi < minX ? minX : xi > maxX ? maxX : xi;
        const py = yi < minY ? minY : yi > maxY ? maxY : yi;
        const dx = xi - px;
        const dy = yi - py;
        if (dx * dx + dy * dy <= r[i] * r[i]) out.push(i);
      }
      if (node.children !== null) {
        for (const c of node.children) {
          if (c.count > 0 && this.looseOverlapsRect(c, minX, minY, maxX, maxY)) stack.push(c);
        }
      }
    }
    return out;
  }

  queryCircle(qx: number, qy: number, radius: number, out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0) return out;
    const { x, y, r } = this.world;
    const stack = this.stack;
    stack.length = 0;
    stack.push(this.root);
    const loose = this.loose;
    while (stack.length > 0) {
      const node = stack.pop() as QNode;
      const items = node.items;
      for (let k = 0; k < items.length; k++) {
        const i = items[k];
        const dx = x[i] - qx;
        const dy = y[i] - qy;
        const rr = r[i] + radius;
        if (dx * dx + dy * dy <= rr * rr) out.push(i);
      }
      if (node.children !== null) {
        for (const c of node.children) {
          if (c.count === 0) continue;
          // Distance du centre du cercle à la zone lâche de l'enfant.
          const lh = c.half * loose;
          const ddx = Math.max(Math.abs(qx - c.cx) - lh, 0);
          const ddy = Math.max(Math.abs(qy - c.cy) - lh, 0);
          if (ddx * ddx + ddy * ddy <= radius * radius) stack.push(c);
        }
      }
    }
    return out;
  }

  /**
   * Parcours « meilleur d'abord » : les nœuds sont explorés par distance
   * croissante entre le point et leur cellule stricte (qui contient les
   * centres de tous les objets du sous-arbre).
   */
  nearest(px: number, py: number, k: number, out: number[]): number[] {
    const heap = this.heap;
    heap.reset(Math.max(0, Math.min(k, this.world.count)));
    if (heap.full) return heap.drainSorted(out);
    const { x, y } = this.world;
    const queue = this.queue;
    queue.clear();
    queue.push(0, this.root);
    while (queue.size > 0) {
      if (heap.full && queue.peekKey() > heap.worst()) break;
      const node = queue.pop();
      const items = node.items;
      for (let m = 0; m < items.length; m++) {
        const i = items[m];
        const dx = x[i] - px;
        const dy = y[i] - py;
        heap.offer(dx * dx + dy * dy, i);
      }
      if (node.children !== null) {
        for (const c of node.children) {
          if (c.count === 0) continue;
          const ddx = Math.max(Math.abs(px - c.cx) - c.half, 0);
          const ddy = Math.max(Math.abs(py - c.cy) - c.half, 0);
          const d2 = ddx * ddx + ddy * ddy;
          if (!heap.full || d2 <= heap.worst()) queue.push(d2, c);
        }
      }
    }
    return heap.drainSorted(out);
  }

  /**
   * Détection des collisions par jointure de sous-arbres.
   *
   * Dans un quadtree lâche, les zones de deux nœuds frères se chevauchent :
   * deux objets rangés dans des branches différentes peuvent se toucher. Pour
   * un nœud, les paires se répartissent donc en quatre familles disjointes :
   *  1. deux objets du nœud lui-même ;
   *  2. un objet du nœud et un objet d'un sous-arbre enfant ;
   *  3. deux objets d'un même sous-arbre enfant (récursion) ;
   *  4. deux objets de sous-arbres enfants différents (jointure croisée).
   * Chaque paire relève d'une seule famille : elle n'est testée qu'une fois.
   *
   * L'élagage des familles 2 et 4 se fait sur la boîte réelle de chaque
   * sous-arbre, recalculée en une passe O(nœuds + n) : les zones lâches de
   * deux nœuds voisins se chevauchent presque toujours et élagueraient mal.
   */
  collisions(out: number[]): number[] {
    out.length = 0;
    if (this.world.count === 0) return out;
    this.buffer.length = 0;
    this.refitBounds(this.root);
    this.collideSubtree(this.root, out);
    return out;
  }

  /** Recalcule la boîte réelle de chaque sous-arbre non vide. */
  private refitBounds(n: QNode): void {
    const { x, y, r } = this.world;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const items = n.items;
    for (let k = 0; k < items.length; k++) {
      const i = items[k];
      const ri = r[i];
      if (x[i] - ri < x0) x0 = x[i] - ri;
      if (y[i] - ri < y0) y0 = y[i] - ri;
      if (x[i] + ri > x1) x1 = x[i] + ri;
      if (y[i] + ri > y1) y1 = y[i] + ri;
    }
    if (n.children !== null) {
      for (const c of n.children) {
        if (c.count === 0) continue;
        this.refitBounds(c);
        if (c.bx0 < x0) x0 = c.bx0;
        if (c.by0 < y0) y0 = c.by0;
        if (c.bx1 > x1) x1 = c.bx1;
        if (c.by1 > y1) y1 = c.by1;
      }
    }
    n.bx0 = x0;
    n.by0 = y0;
    n.bx1 = x1;
    n.by1 = y1;
  }

  private collideSubtree(node: QNode, out: number[]): void {
    const items = node.items;
    // Famille 1.
    for (let a = 0; a < items.length - 1; a++) this.testAgainst(items[a], items, a + 1, items.length, out);
    const children = node.children;
    if (children === null) return;
    for (const c of children) {
      if (c.count === 0) continue;
      this.rangeVsSubtree(items, 0, items.length, c, out); // famille 2
      this.collideSubtree(c, out); // famille 3
    }
    // Famille 4 : les 6 couples de frères.
    for (let a = 0; a < 3; a++) {
      for (let b = a + 1; b < 4; b++) this.crossSubtrees(children[a], children[b], out);
    }
  }

  /** Toutes les paires (objet du sous-arbre de a, objet du sous-arbre de b). */
  private crossSubtrees(a: QNode, b: QNode, out: number[]): void {
    if (a.count === 0 || b.count === 0) return;
    if (a.bx0 > b.bx1 || b.bx0 > a.bx1 || a.by0 > b.by1 || b.by0 > a.by1) return;
    // Objets de a contre tout le sous-arbre de b (y compris les objets de b).
    this.rangeVsSubtree(a.items, 0, a.items.length, b, out);
    if (a.children === null) return;
    // Objets de b contre les sous-arbres enfants de a.
    for (const ca of a.children) this.rangeVsSubtree(b.items, 0, b.items.length, ca, out);
    // Sous-arbres enfants de a contre sous-arbres enfants de b.
    if (b.children === null) {
      // b est une feuille : ses objets sont déjà traités, il ne reste rien.
      return;
    }
    for (const ca of a.children) for (const cb of b.children) this.crossSubtrees(ca, cb, out);
  }

  /**
   * Teste les objets src[s..e) contre tout le sous-arbre de n. Les candidats
   * sont filtrés sur la boîte réelle de chaque nœud visité ; la liste filtrée
   * est empilée dans un tampon partagé pour éviter les allocations.
   */
  private rangeVsSubtree(src: number[], s: number, e: number, n: QNode, out: number[]): void {
    if (s >= e || n.count === 0) return;
    const { x, y, r } = this.world;
    const buf = this.buffer;
    const minX = n.bx0;
    const maxX = n.bx1;
    const minY = n.by0;
    const maxY = n.by1;
    const fs = buf.length;
    for (let k = s; k < e; k++) {
      const j = src[k];
      if (x[j] + r[j] >= minX && x[j] - r[j] <= maxX && y[j] + r[j] >= minY && y[j] - r[j] <= maxY) buf.push(j);
    }
    const fe = buf.length;
    if (fs < fe) {
      const items = n.items;
      for (let k = 0; k < items.length; k++) this.testAgainst(items[k], buf, fs, fe, out);
      if (n.children !== null) for (const c of n.children) this.rangeVsSubtree(buf, fs, fe, c, out);
    }
    buf.length = fs;
  }

  /** Teste l'objet i contre list[s..e) et ajoute les paires en contact. */
  private testAgainst(i: number, list: number[], s: number, e: number, out: number[]): void {
    const { x, y, r } = this.world;
    const xi = x[i];
    const yi = y[i];
    const ri = r[i];
    for (let k = s; k < e; k++) {
      const j = list[k];
      const dx = xi - x[j];
      const dy = yi - y[j];
      const rr = ri + r[j];
      if (dx * dx + dy * dy <= rr * rr) {
        if (i < j) out.push(i, j);
        else out.push(j, i);
      }
    }
  }


  memoryBytes(): number {
    let bytes = jsArrayBytes(this.nodeOf.length);
    const visit = (n: QNode): void => {
      bytes += jsObjectBytes(12) + jsArrayBytes(n.items.length);
      if (n.children !== null) {
        bytes += jsArrayBytes(4);
        for (const c of n.children) visit(c);
      }
    };
    visit(this.root);
    return bytes;
  }

  debugDraw(sink: DebugSink): void {
    const visit = (n: QNode): void => {
      sink.box(n.cx - n.half, n.cy - n.half, n.cx + n.half, n.cy + n.half, n.depth);
      if (n.children !== null) for (const c of n.children) visit(c);
    };
    visit(this.root);
  }

  /** Statistiques de forme, pour le rapport. */
  stats(): { nodes: number; leaves: number; maxDepth: number } {
    let nodes = 0;
    let leaves = 0;
    let maxDepth = 0;
    const visit = (n: QNode): void => {
      nodes++;
      if (n.depth > maxDepth) maxDepth = n.depth;
      if (n.children === null) leaves++;
      else for (const c of n.children) visit(c);
    };
    visit(this.root);
    return { nodes, leaves, maxDepth };
  }

  /** Vérifie les invariants (utilisé par les tests). Lève une erreur sinon. */
  validate(): void {
    const { x, y, r } = this.world;
    const seen = new Uint8Array(this.world.count);
    const visit = (n: QNode): number => {
      let total = n.items.length;
      for (const i of n.items) {
        if (this.nodeOf[i] !== n) throw new Error(`nodeOf incohérent pour ${i}`);
        if (seen[i]) throw new Error(`objet ${i} présent deux fois`);
        seen[i] = 1;
        if (n.parent !== null) {
          if (Math.abs(x[i] - n.cx) > n.half || Math.abs(y[i] - n.cy) > n.half) {
            throw new Error(`centre de ${i} hors de la cellule de son nœud`);
          }
          if (!this.fitsInChild(n.parent, r[i])) throw new Error(`objet ${i} trop grand pour son nœud`);
        }
      }
      if (n.children !== null) for (const c of n.children) total += visit(c);
      if (total !== n.count) throw new Error(`effectif incohérent (${total} != ${n.count})`);
      return total;
    };
    const total = visit(this.root);
    if (total !== this.world.count) throw new Error('objets manquants');
  }
}
