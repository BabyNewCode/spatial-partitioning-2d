/**
 * Files de priorité et marqueur de visite partagés par les structures.
 */

/**
 * Tas max de taille bornée k : conserve les k meilleurs candidats vus.
 *
 * L'ordre est lexicographique sur (distance², identifiant) pour que toutes
 * les structures renvoient exactement le même résultat, même en cas
 * d'égalité de distance. Coût : O(log k) par candidat proposé.
 */
export class KnnHeap {
  private d: Float64Array;
  private ids: Int32Array;
  private size = 0;
  private k = 0;

  constructor(capacity = 16) {
    this.d = new Float64Array(capacity);
    this.ids = new Int32Array(capacity);
  }

  reset(k: number): void {
    if (k > this.d.length) {
      this.d = new Float64Array(k);
      this.ids = new Int32Array(k);
    }
    this.k = k;
    this.size = 0;
  }

  get count(): number {
    return this.size;
  }

  get full(): boolean {
    return this.size >= this.k;
  }

  /** Distance² du pire candidat retenu, +∞ tant que le tas n'est pas plein. */
  worst(): number {
    return this.size < this.k ? Infinity : this.d[0];
  }

  /** Propose un candidat ; il est gardé s'il fait partie des k meilleurs. */
  offer(dist2: number, id: number): void {
    const d = this.d;
    const ids = this.ids;
    if (this.size < this.k) {
      // Insertion en fin de tas puis remontée.
      let i = this.size++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (d[p] > dist2 || (d[p] === dist2 && ids[p] > id)) break;
        d[i] = d[p];
        ids[i] = ids[p];
        i = p;
      }
      d[i] = dist2;
      ids[i] = id;
      return;
    }
    if (this.k === 0) return;
    if (dist2 > d[0] || (dist2 === d[0] && id >= ids[0])) return;
    // Le candidat remplace le pire élément (la racine) puis redescend.
    siftDown(d, ids, this.size, dist2, id);
  }

  /** Vide le tas dans `out`, trié du plus proche au plus lointain. */
  drainSorted(out: number[]): number[] {
    const n = this.size;
    out.length = n;
    const d = this.d;
    const ids = this.ids;
    for (let last = n - 1; last >= 0; last--) {
      out[last] = ids[0];
      // Le dernier élément prend la place de la racine extraite.
      siftDown(d, ids, last, d[last], ids[last]);
    }
    this.size = 0;
    return out;
  }
}

/** Place (dist, id) à partir de la racine d'un tas max de taille n. */
function siftDown(d: Float64Array, ids: Int32Array, n: number, dist: number, id: number): void {
  let i = 0;
  for (;;) {
    const l = 2 * i + 1;
    if (l >= n) break;
    let c = l;
    const r = l + 1;
    if (r < n && (d[r] > d[l] || (d[r] === d[l] && ids[r] > ids[l]))) c = r;
    if (d[c] < dist || (d[c] === dist && ids[c] < id)) break;
    d[i] = d[c];
    ids[i] = ids[c];
    i = c;
  }
  d[i] = dist;
  ids[i] = id;
}

/**
 * Tas min générique (clé numérique + valeur), pour les parcours « meilleur
 * d'abord » des arbres : on explore toujours le nœud le plus proche du point.
 */
export class MinQueue<T> {
  private keys: number[] = [];
  private vals: T[] = [];

  get size(): number {
    return this.keys.length;
  }

  clear(): void {
    this.keys.length = 0;
    this.vals.length = 0;
  }

  peekKey(): number {
    return this.keys[0];
  }

  push(key: number, val: T): void {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }

  pop(): T {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const lastKey = keys.pop() as number;
    const lastVal = vals.pop() as T;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastKey) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lastKey;
      vals[i] = lastVal;
    }
    return top;
  }
}

/**
 * Marqueur de visite : évite de renvoyer deux fois un objet stocké dans
 * plusieurs cellules. Incrémenter la génération remplace une remise à zéro
 * en O(n) à chaque requête.
 */
export class VisitMarker {
  private marks = new Uint32Array(0);
  private gen = 0;

  ensure(n: number): void {
    if (this.marks.length < n) {
      this.marks = new Uint32Array(n);
      this.gen = 0;
    }
  }

  /** Démarre une nouvelle requête ; renvoie la génération à écrire dans `marks`. */
  begin(): number {
    this.gen++;
    if (this.gen === 0xffffffff) {
      this.marks.fill(0);
      this.gen = 1;
    }
    return this.gen;
  }

  get array(): Uint32Array {
    return this.marks;
  }

  get bytes(): number {
    return this.marks.byteLength;
  }
}
