/**
 * Monde 2D : un rectangle [0, width] x [0, height] peuplé de disques.
 *
 * Les données sont rangées en « structure de tableaux » (un Float64Array par
 * attribut) plutôt qu'en tableau d'objets : les parcours sont contigus en
 * mémoire et les structures spatiales manipulent de simples indices entiers.
 * L'identifiant d'un objet est son indice dans ces tableaux.
 */
export class World {
  readonly count: number;
  readonly width: number;
  readonly height: number;

  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly r: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  /** 1 si l'objet se déplace, 0 s'il est statique. */
  readonly mobile: Uint8Array;

  /** Identifiants des objets déplacés depuis la dernière mise à jour. */
  readonly moved: Int32Array;
  movedCount = 0;

  maxRadius = 0;
  meanRadius = 0;

  constructor(count: number, width: number, height: number) {
    this.count = count;
    this.width = width;
    this.height = height;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.r = new Float64Array(count);
    this.vx = new Float64Array(count);
    this.vy = new Float64Array(count);
    this.mobile = new Uint8Array(count);
    this.moved = new Int32Array(count);
  }

  /** Recalcule les statistiques de rayon utilisées par certaines structures. */
  computeStats(): void {
    let max = 0;
    let sum = 0;
    for (let i = 0; i < this.count; i++) {
      const r = this.r[i];
      if (r > max) max = r;
      sum += r;
    }
    this.maxRadius = max;
    this.meanRadius = this.count > 0 ? sum / this.count : 0;
  }

  /**
   * Avance la simulation d'un pas de temps : les objets mobiles se déplacent
   * en ligne droite et rebondissent sur les bords. Remplit `moved`.
   */
  step(dt = 1): void {
    const { x, y, vx, vy, mobile, moved, width: w, height: h } = this;
    let m = 0;
    for (let i = 0; i < this.count; i++) {
      if (mobile[i] === 0) continue;
      let nx = x[i] + vx[i] * dt;
      let ny = y[i] + vy[i] * dt;
      if (nx < 0) {
        nx = -nx;
        vx[i] = -vx[i];
      } else if (nx > w) {
        nx = 2 * w - nx;
        vx[i] = -vx[i];
      }
      if (ny < 0) {
        ny = -ny;
        vy[i] = -vy[i];
      } else if (ny > h) {
        ny = 2 * h - ny;
        vy[i] = -vy[i];
      }
      // Garde-fou si la vitesse dépasse la taille du monde.
      x[i] = nx < 0 ? 0 : nx > w ? w : nx;
      y[i] = ny < 0 ? 0 : ny > h ? h : ny;
      moved[m++] = i;
    }
    this.movedCount = m;
  }

  /** Déclare tous les objets comme déplacés (après une modification manuelle). */
  markAllMoved(): void {
    for (let i = 0; i < this.count; i++) this.moved[i] = i;
    this.movedCount = this.count;
  }

  /** Copie profonde, pour rejouer une même scène sur plusieurs structures. */
  clone(): World {
    const c = new World(this.count, this.width, this.height);
    c.x.set(this.x);
    c.y.set(this.y);
    c.r.set(this.r);
    c.vx.set(this.vx);
    c.vy.set(this.vy);
    c.mobile.set(this.mobile);
    c.computeStats();
    return c;
  }
}
