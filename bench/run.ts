/**
 * Campagne de mesures comparatives.
 *
 * Expérience principale : pour chaque scénario (répartition x taille), chaque
 * nombre d'objets et chaque structure, on mesure :
 *  - le temps de construction (médiane de plusieurs constructions) ;
 *  - l'occupation mémoire (estimation analytique et variation du tas) ;
 *  - le temps moyen d'une requête rectangle, cercle et kNN (k = 10) ;
 *  - le temps de détection de toutes les collisions ;
 *  - en dynamique, le coût par image de la mise à jour puis des collisions.
 *
 * Expérience « mobilité » : à N fixé, on fait varier la proportion d'objets
 * mobiles (0 %, 10 %, 50 %, 100 %) pour isoler le coût de mise à jour.
 *
 * Usage : npm run bench            (campagne complète)
 *         npm run bench:quick      (version réduite, ~1 min)
 * Options : --sizes=500,2000  --only=grid,bvh  --out=results/benchmark.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { dirname } from 'node:path';
import { Rng } from '../src/core/random.ts';
import { generateWorld, type Distribution, type SizeProfile } from '../src/core/scenario.ts';
import type { SpatialIndex } from '../src/core/SpatialIndex.ts';
import type { World } from '../src/core/World.ts';
import { STRUCTURES, type StructureEntry } from '../src/structures/index.ts';
import { collectGarbage, gcAvailable, heapDelta, measure, median, now } from './measure.ts';

// ------------------------------------------------------------ configuration

const args = new Map<string, string>();
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, '').split('=');
  args.set(k, v ?? 'true');
}
const QUICK = args.has('quick');

const SIZES = args.has('sizes')
  ? (args.get('sizes') as string).split(',').map(Number)
  : QUICK
    ? [500, 2000, 5000]
    : [500, 1000, 2000, 5000, 10000, 20000, 50000];

const SCENARIOS: { distribution: Distribution; sizes: SizeProfile }[] = [
  { distribution: 'uniform', sizes: 'homogeneous' },
  { distribution: 'uniform', sizes: 'variable' },
  { distribution: 'clustered', sizes: 'homogeneous' },
  { distribution: 'clustered', sizes: 'variable' },
];

const ONLY = args.has('only') ? new Set((args.get('only') as string).split(',')) : null;
const SELECTED: StructureEntry[] = STRUCTURES.filter((s) => ONLY === null || ONLY.has(s.id));

const OUT = args.get('out') ?? (QUICK ? 'results/benchmark-quick.json' : 'results/benchmark.json');

/** Nombre de requêtes par lot, demi-côté du rectangle, rayon du cercle, k. */
const QUERY_COUNT = 256;
const RECT_HALF = 10;
const CIRCLE_RADIUS = 10;
const K = 10;
/** Images mesurées en dynamique (après 2 images d'échauffement). */
const FRAMES = QUICK ? 8 : 20;
/** Au-delà de ce N, la force brute ne joue que 3 images (O(n²) par image). */
const BRUTE_FEW_FRAMES = 10000;

const MOBILITY_N = QUICK ? 5000 : 20000;
const MOBILITY_FRACTIONS = [0, 0.1, 0.5, 1];

// ------------------------------------------------------------ types

export interface ResultRow {
  experiment: 'main' | 'mobility';
  distribution: Distribution;
  sizes: SizeProfile;
  n: number;
  movingFraction: number;
  structure: string;
  label: string;
  buildMs: number;
  memEstBytes: number;
  memHeapBytes: number;
  rectUs: number;
  circleUs: number;
  knnUs: number;
  collisionMs: number;
  pairs: number;
  updateMs: number;
  frameCollisionMs: number;
  frameMs: number;
  /** Statistiques propres à la structure (profondeur, nombre d'échanges, etc.). */
  extra: Record<string, number>;
}

interface Queries {
  cx: Float64Array;
  cy: Float64Array;
}

// ------------------------------------------------------------ mesures

/**
 * Les requêtes sont centrées sur des objets tirés au hasard : c'est le cas
 * typique d'un jeu (ennemis à portée d'une unité, voisins d'une particule).
 */
function makeQueries(world: World, seed: number): Queries {
  const rng = new Rng(seed);
  const cx = new Float64Array(QUERY_COUNT);
  const cy = new Float64Array(QUERY_COUNT);
  for (let q = 0; q < QUERY_COUNT; q++) {
    const i = rng.int(world.count);
    cx[q] = world.x[i] + rng.range(-2, 2);
    cy[q] = world.y[i] + rng.range(-2, 2);
  }
  return { cx, cy };
}

function structureStats(s: SpatialIndex): Record<string, number> {
  const anyS = s as unknown as {
    stats?: () => Record<string, number>;
    params?: Record<string, number>;
  };
  return { ...(anyS.stats ? anyS.stats() : {}), ...(anyS.params ?? {}) };
}

function runOne(
  entry: StructureEntry,
  base: World,
  queries: Queries,
  experiment: ResultRow['experiment'],
  distribution: Distribution,
  sizes: SizeProfile,
  movingFraction: number,
  staticPhase: boolean,
): ResultRow {
  const n = base.count;
  const out: number[] = [];
  const world = base.clone();
  let buildMs = NaN;
  let memEstBytes = NaN;
  let memHeapBytes = NaN;
  let rectUs = NaN;
  let circleUs = NaN;
  let knnUs = NaN;
  let collisionMs = NaN;
  let pairs = NaN;
  let extra: Record<string, number> = {};

  if (staticPhase) {
    // Construction : une construction d'échauffement, puis la médiane.
    let s = entry.create();
    s.build(world);
    buildMs = measure(() => {
      s = entry.create();
      s.build(world);
    });

    // Mémoire : estimation et variation mesurée du tas.
    collectGarbage();
    const h = heapDelta(() => {
      const t = entry.create();
      t.build(world);
      return t;
    });
    s = h.value;
    memHeapBytes = gcAvailable ? h.bytes : NaN;
    memEstBytes = s.memoryBytes();
    extra = structureStats(s);

    // Requêtes : un lot d'échauffement puis des lots chronométrés.
    const { cx, cy } = queries;
    const rect = (): void => {
      for (let q = 0; q < QUERY_COUNT; q++) {
        s.queryRect(cx[q] - RECT_HALF, cy[q] - RECT_HALF, cx[q] + RECT_HALF, cy[q] + RECT_HALF, out);
      }
    };
    const circle = (): void => {
      for (let q = 0; q < QUERY_COUNT; q++) s.queryCircle(cx[q], cy[q], CIRCLE_RADIUS, out);
    };
    const knn = (): void => {
      for (let q = 0; q < QUERY_COUNT; q++) s.nearest(cx[q], cy[q], K, out);
    };
    rect();
    rectUs = (measure(rect) / QUERY_COUNT) * 1000;
    circle();
    circleUs = (measure(circle) / QUERY_COUNT) * 1000;
    knn();
    knnUs = (measure(knn) / QUERY_COUNT) * 1000;

    // Collisions sur la scène statique.
    s.collisions(out);
    pairs = out.length / 2;
    collisionMs = measure(() => s.collisions(out));
  }

  // Phase dynamique : même trajectoire pour toutes les structures.
  const dynWorld = base.clone();
  const d = entry.create();
  d.build(dynWorld);
  for (let f = 0; f < 2; f++) {
    dynWorld.step();
    d.update();
    d.collisions(out);
  }
  const frames = entry.id === 'brute' && n >= BRUTE_FEW_FRAMES ? 3 : FRAMES;
  const updates: number[] = [];
  const colls: number[] = [];
  const reinserts: number[] = [];
  const swaps: number[] = [];
  for (let f = 0; f < frames; f++) {
    dynWorld.step();
    const t0 = now();
    d.update();
    const t1 = now();
    d.collisions(out);
    const t2 = now();
    updates.push(t1 - t0);
    colls.push(t2 - t1);
    const dd = d as unknown as { lastReinserts?: number; lastSwaps?: number };
    if (dd.lastReinserts !== undefined) reinserts.push(dd.lastReinserts);
    if (dd.lastSwaps !== undefined) swaps.push(dd.lastSwaps);
  }
  if (reinserts.length > 0) extra.reinsertsPerFrame = median(reinserts);
  if (swaps.length > 0) extra.swapsPerFrame = median(swaps);
  const updateMs = median(updates);
  const frameCollisionMs = median(colls);

  return {
    experiment, distribution, sizes, n, movingFraction,
    structure: entry.id, label: entry.label,
    buildMs, memEstBytes, memHeapBytes, rectUs, circleUs, knnUs, collisionMs, pairs,
    updateMs, frameCollisionMs, frameMs: updateMs + frameCollisionMs, extra,
  };
}

// ------------------------------------------------------------ programme

function fmt(v: number, digits = 2): string {
  return Number.isFinite(v) ? v.toFixed(digits) : '-';
}

/**
 * Échauffement global : chaque structure exécute toutes ses opérations sur
 * plusieurs scènes avant la première mesure, pour que le compilateur à la
 * volée ait optimisé le code. Sans cela, les premières mesures (petits N du
 * premier scénario) seraient faussées par l'interprétation du code froid.
 */
function warmUp(): void {
  // En mode rapide (démonstration), un seul passage sur un seul scénario.
  const scenarios = QUICK ? SCENARIOS.slice(0, 1) : SCENARIOS;
  const reps = QUICK ? 1 : 3;
  for (const sc of scenarios) {
    const base = generateWorld({ count: 3000, distribution: sc.distribution, sizes: sc.sizes, seed: 1 });
    const queries = makeQueries(base, 1);
    for (const entry of SELECTED) {
      for (let rep = 0; rep < reps; rep++) runOne(entry, base, queries, 'main', sc.distribution, sc.sizes, 1, true);
    }
  }
}

function main(): void {
  if (!gcAvailable) console.warn('Attention : lancer avec --expose-gc pour mesurer la mémoire.');
  const rows: ResultRow[] = [];
  const t0 = now();
  warmUp();
  console.log(`Échauffement terminé (${((now() - t0) / 1000).toFixed(1)} s).`);

  // Expérience principale.
  for (const sc of SCENARIOS) {
    for (const n of SIZES) {
      const base = generateWorld({ count: n, distribution: sc.distribution, sizes: sc.sizes, seed: 1000 + n });
      const queries = makeQueries(base, 7 + n);
      const pairCounts = new Map<string, number>();
      for (const entry of SELECTED) {
        const row = runOne(entry, base, queries, 'main', sc.distribution, sc.sizes, 1, true);
        rows.push(row);
        pairCounts.set(entry.id, row.pairs);
        console.log(
          `[${sc.distribution}/${sc.sizes}] n=${n} ${entry.label.padEnd(16)} ` +
            `build=${fmt(row.buildMs)}ms rect=${fmt(row.rectUs)}µs knn=${fmt(row.knnUs)}µs ` +
            `coll=${fmt(row.collisionMs)}ms (${row.pairs} paires) maj=${fmt(row.updateMs)}ms ` +
            `mem=${fmt(row.memEstBytes / 1024, 0)}Kio`,
        );
      }
      // Contrôle croisé : toutes les structures doivent trouver le même nombre de paires.
      const distinct = new Set(pairCounts.values());
      if (distinct.size > 1) {
        console.error(`INCOHÉRENCE des collisions pour n=${n} :`, Object.fromEntries(pairCounts));
        process.exitCode = 1;
      }
      collectGarbage();
    }
  }

  // Expérience mobilité.
  const mobilityScenarios = [SCENARIOS[0], SCENARIOS[3]];
  for (const sc of mobilityScenarios) {
    for (const fraction of MOBILITY_FRACTIONS) {
      const base = generateWorld({
        count: MOBILITY_N, distribution: sc.distribution, sizes: sc.sizes, seed: 4242, movingFraction: fraction,
      });
      for (const entry of SELECTED) {
        if (entry.id === 'brute') continue;
        const row = runOne(entry, base, makeQueries(base, 1), 'mobility', sc.distribution, sc.sizes, fraction, false);
        rows.push(row);
        console.log(
          `[mobilité ${sc.distribution}/${sc.sizes}] ${Math.round(fraction * 100)} % ${entry.label.padEnd(16)} ` +
            `maj=${fmt(row.updateMs, 3)}ms coll=${fmt(row.frameCollisionMs)}ms`,
        );
      }
    }
  }

  const meta = {
    date: new Date().toISOString(),
    durationS: Math.round((now() - t0) / 1000),
    node: process.version,
    platform: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? 'inconnu',
    cores: cpus().length,
    totalMemGiB: Math.round(totalmem() / 2 ** 30),
    gc: gcAvailable,
    config: {
      quick: QUICK, sizes: SIZES, queryCount: QUERY_COUNT, rectHalf: RECT_HALF,
      circleRadius: CIRCLE_RADIUS, k: K, frames: FRAMES, mobilityN: MOBILITY_N,
    },
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ meta, rows }, null, 1));

  // Export CSV (une ligne par mesure).
  const cols: (keyof ResultRow)[] = [
    'experiment', 'distribution', 'sizes', 'n', 'movingFraction', 'structure', 'buildMs', 'memEstBytes',
    'memHeapBytes', 'rectUs', 'circleUs', 'knnUs', 'collisionMs', 'pairs', 'updateMs', 'frameCollisionMs', 'frameMs',
  ];
  const csv = [cols.join(',')]
    .concat(rows.map((r) => cols.map((c) => (typeof r[c] === 'number' ? fmt(r[c] as number, 4) : r[c])).join(',')))
    .join('\n');
  writeFileSync(OUT.replace(/\.json$/, '.csv'), csv + '\n');
  console.log(`\nRésultats écrits dans ${OUT} (${meta.durationS} s).`);
}

main();
