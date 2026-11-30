/**
 * Génération de scènes paramétrées, selon les quatre axes de variation du
 * sujet : nombre d'objets, répartition, taille, caractère statique/dynamique.
 */
import { Rng } from './random.ts';
import { World } from './World.ts';

export type Distribution = 'uniform' | 'clustered';
export type SizeProfile = 'homogeneous' | 'variable';

export interface ScenarioParams {
  /** Nombre d'objets. */
  count: number;
  distribution: Distribution;
  sizes: SizeProfile;
  /**
   * Densité moyenne (objets par unité de surface). Le côté du monde vaut
   * sqrt(count / density) : la densité reste constante quand N augmente.
   */
  density?: number;
  /** Rayon de référence des objets « normaux ». */
  baseRadius?: number;
  /** Vitesse maximale (unités par pas de simulation). */
  maxSpeed?: number;
  /** Proportion d'objets mobiles, entre 0 (scène statique) et 1. */
  movingFraction?: number;
  /** Nombre moyen d'objets par amas (répartition « clustered »). */
  clusterSize?: number;
  /** Densité locale d'un amas, en multiple de la densité moyenne. */
  clusterDensityFactor?: number;
  seed?: number;
}

export const DEFAULT_SCENARIO = {
  density: 0.05,
  baseRadius: 1,
  maxSpeed: 0.5,
  movingFraction: 1,
  clusterSize: 200,
  clusterDensityFactor: 8,
  seed: 42,
} as const;

/**
 * Profil de taille « très variable » : 95 % de petits objets (rayon entre
 * 0,5 et 1,5 fois la référence) et 5 % de grands objets (rayon entre 4 et 16
 * fois la référence, loi log-uniforme). Le rapport entre extrêmes atteint 32,
 * comme entre un projectile et un bâtiment.
 */
function drawRadius(rng: Rng, sizes: SizeProfile, base: number): number {
  if (sizes === 'homogeneous') return base;
  if (rng.next() < 0.95) return base * rng.range(0.5, 1.5);
  return base * 4 * Math.pow(4, rng.next());
}

export function generateWorld(params: ScenarioParams): World {
  const p = { ...DEFAULT_SCENARIO, ...params };
  const rng = new Rng(p.seed);
  const side = Math.sqrt(Math.max(1, p.count) / p.density);
  const world = new World(p.count, side, side);

  for (let i = 0; i < p.count; i++) world.r[i] = drawRadius(rng, p.sizes, p.baseRadius);

  if (p.distribution === 'uniform') {
    for (let i = 0; i < p.count; i++) {
      world.x[i] = rng.range(0, side);
      world.y[i] = rng.range(0, side);
      const a = rng.range(0, 2 * Math.PI);
      const s = rng.range(0, p.maxSpeed);
      world.vx[i] = Math.cos(a) * s;
      world.vy[i] = Math.sin(a) * s;
    }
  } else {
    // Amas gaussiens. L'écart-type est choisi pour que la densité locale d'un
    // amas vaille clusterDensityFactor fois la densité moyenne, quelle que
    // soit la taille du monde. Les membres d'un amas partagent une vitesse
    // commune (troupe, essaim) plus une petite composante individuelle.
    const clusters = Math.max(1, Math.round(p.count / p.clusterSize));
    const perCluster = p.count / clusters;
    const sigma = Math.sqrt(perCluster / (2 * Math.PI * p.clusterDensityFactor * p.density));
    const cx = new Float64Array(clusters);
    const cy = new Float64Array(clusters);
    const cvx = new Float64Array(clusters);
    const cvy = new Float64Array(clusters);
    for (let c = 0; c < clusters; c++) {
      cx[c] = rng.range(0, side);
      cy[c] = rng.range(0, side);
      const a = rng.range(0, 2 * Math.PI);
      const s = rng.range(0, p.maxSpeed * 0.8);
      cvx[c] = Math.cos(a) * s;
      cvy[c] = Math.sin(a) * s;
    }
    for (let i = 0; i < p.count; i++) {
      const c = rng.int(clusters);
      let x: number;
      let y: number;
      // Rejet des tirages hors du monde.
      do {
        x = cx[c] + rng.gaussian() * sigma;
        y = cy[c] + rng.gaussian() * sigma;
      } while (x < 0 || x > side || y < 0 || y > side);
      world.x[i] = x;
      world.y[i] = y;
      const a = rng.range(0, 2 * Math.PI);
      const s = rng.range(0, p.maxSpeed * 0.2);
      world.vx[i] = cvx[c] + Math.cos(a) * s;
      world.vy[i] = cvy[c] + Math.sin(a) * s;
    }
  }

  for (let i = 0; i < p.count; i++) world.mobile[i] = rng.next() < p.movingFraction ? 1 : 0;
  world.computeStats();
  world.markAllMoved();
  return world;
}

/** Libellé court d'un scénario, utilisé dans les résultats et les figures. */
export function scenarioLabel(distribution: Distribution, sizes: SizeProfile): string {
  const d = distribution === 'uniform' ? 'uniforme' : 'amas';
  const s = sizes === 'homogeneous' ? 'tailles homogènes' : 'tailles variables';
  return `${d}, ${s}`;
}
