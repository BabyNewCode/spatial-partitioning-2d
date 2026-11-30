/**
 * Outils de mesure : chronométrage robuste et mesure du tas V8.
 *
 * En JavaScript, une mesure isolée est bruitée (compilation à la volée,
 * ramasse-miettes). On répète donc chaque mesure, on garde la médiane, et on
 * force un passage du ramasse-miettes entre deux phases quand Node est lancé
 * avec --expose-gc.
 */
import { performance } from 'node:perf_hooks';

const gcFn = (globalThis as { gc?: () => void }).gc;

export const gcAvailable = typeof gcFn === 'function';

export function collectGarbage(): void {
  if (gcFn) {
    gcFn();
    gcFn();
  }
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface MeasureOptions {
  /** Nombre minimal de répétitions. */
  minReps?: number;
  /** Nombre maximal de répétitions. */
  maxReps?: number;
  /** Budget de temps total (ms) au-delà duquel on cesse de répéter. */
  budgetMs?: number;
}

/**
 * Exécute `fn` plusieurs fois et renvoie la durée médiane d'un appel, en ms.
 * `setup` (non chronométré) est appelé avant chaque répétition.
 */
export function measure(fn: () => void, options: MeasureOptions = {}, setup?: () => void): number {
  const minReps = options.minReps ?? 3;
  const maxReps = options.maxReps ?? 100;
  const budget = options.budgetMs ?? 250;
  const times: number[] = [];
  let spent = 0;
  while (times.length < maxReps) {
    if (setup) setup();
    const t0 = performance.now();
    fn();
    const dt = performance.now() - t0;
    times.push(dt);
    spent += dt;
    // Une seule répétition suffit pour les mesures très longues (force brute).
    if (dt > 1500) break;
    if (times.length >= minReps && spent > budget) break;
  }
  return median(times);
}

/**
 * Mémoire vive utilisée par le programme : tas V8 + tampons des tableaux
 * typés, qui sont alloués hors du tas (`arrayBuffers`).
 */
function usedBytes(): number {
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
}

/** Variation de la mémoire (octets) due à l'exécution de `alloc`, après GC. */
export function heapDelta<T>(alloc: () => T): { value: T; bytes: number } {
  collectGarbage();
  const before = usedBytes();
  const value = alloc();
  collectGarbage();
  const after = usedBytes();
  return { value, bytes: Math.max(0, after - before) };
}

export function now(): number {
  return performance.now();
}
