/**
 * Générateur pseudo-aléatoire déterministe (mulberry32).
 *
 * Les scènes de test et de benchmark doivent être reproductibles : à graine
 * égale, on obtient exactement le même monde, ce qui permet de comparer les
 * structures sur des données identiques et de rejouer une mesure.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Flottant uniforme dans [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Flottant uniforme dans [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Entier uniforme dans [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  /** Tirage gaussien centré réduit (Box-Muller). */
  gaussian(): number {
    let u = 0;
    while (u === 0) u = this.next();
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
}
