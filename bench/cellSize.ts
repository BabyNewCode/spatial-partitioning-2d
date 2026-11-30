/**
 * Balayage de la taille de cellule pour la grille uniforme et le spatial hash.
 *
 * La taille de cellule est LE paramètre des méthodes à base de cellules :
 * trop petite, chaque objet occupe beaucoup de cellules ; trop grande,
 * chaque cellule contient beaucoup d'objets à tester deux à deux. On mesure
 * ici l'effet de ce réglage pour justifier la valeur par défaut.
 *
 * Usage : npm run bench:cellsize   (option --n=20000)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Rng } from '../src/core/random.ts';
import { generateWorld, type Distribution, type SizeProfile } from '../src/core/scenario.ts';
import type { SpatialIndex } from '../src/core/SpatialIndex.ts';
import { SpatialHash } from '../src/structures/SpatialHash.ts';
import { defaultCellSize, UniformGrid } from '../src/structures/UniformGrid.ts';
import { measure, median, now } from './measure.ts';

const nArg = process.argv.find((a) => a.startsWith('--n='));
const N = nArg ? Number(nArg.slice(4)) : 20000;
/** Taille de cellule en multiples du diamètre moyen des objets. */
const FACTORS = [0.5, 1, 1.5, 2, 3, 4, 8, 16];
const SCENARIOS: { distribution: Distribution; sizes: SizeProfile }[] = [
  { distribution: 'uniform', sizes: 'homogeneous' },
  { distribution: 'uniform', sizes: 'variable' },
  { distribution: 'clustered', sizes: 'homogeneous' },
  { distribution: 'clustered', sizes: 'variable' },
];

interface CellRow {
  distribution: Distribution;
  sizes: SizeProfile;
  structure: string;
  factor: number | 'auto';
  cellSize: number;
  buildMs: number;
  rectUs: number;
  knnUs: number;
  collisionMs: number;
  updateMs: number;
  memEstBytes: number;
}

const rows: CellRow[] = [];
const out: number[] = [];

for (const sc of SCENARIOS) {
  const base = generateWorld({ count: N, distribution: sc.distribution, sizes: sc.sizes, seed: 99 });
  const diameter = 2 * base.meanRadius;
  const auto = defaultCellSize(base);
  const rng = new Rng(5);
  const qx = new Float64Array(256);
  const qy = new Float64Array(256);
  for (let q = 0; q < 256; q++) {
    const i = rng.int(N);
    qx[q] = base.x[i];
    qy[q] = base.y[i];
  }
  const settings: { factor: number | 'auto'; cell: number }[] = FACTORS.map((f) => ({ factor: f, cell: f * diameter }));
  settings.push({ factor: 'auto', cell: auto });

  for (const { factor, cell } of settings) {
    const makers: [string, () => SpatialIndex][] = [
      ['grid', () => new UniformGrid({ cellSize: cell })],
      ['hash', () => new SpatialHash({ cellSize: cell })],
    ];
    for (const [id, make] of makers) {
      const world = base.clone();
      let s = make();
      s.build(world);
      const buildMs = measure(() => {
        s = make();
        s.build(world);
      });
      const rect = (): void => {
        for (let q = 0; q < 256; q++) s.queryRect(qx[q] - 10, qy[q] - 10, qx[q] + 10, qy[q] + 10, out);
      };
      const knn = (): void => {
        for (let q = 0; q < 256; q++) s.nearest(qx[q], qy[q], 10, out);
      };
      rect();
      knn();
      const rectUs = (measure(rect) / 256) * 1000;
      const knnUs = (measure(knn) / 256) * 1000;
      s.collisions(out);
      const collisionMs = measure(() => s.collisions(out));
      const updates: number[] = [];
      for (let f = 0; f < 12; f++) {
        world.step();
        const t0 = now();
        s.update();
        if (f >= 2) updates.push(now() - t0);
      }
      const row: CellRow = {
        distribution: sc.distribution, sizes: sc.sizes, structure: id, factor, cellSize: cell,
        buildMs, rectUs, knnUs, collisionMs, updateMs: median(updates), memEstBytes: s.memoryBytes(),
      };
      rows.push(row);
      console.log(
        `[${sc.distribution}/${sc.sizes}] ${id} facteur=${factor} cellule=${cell.toFixed(2)} ` +
          `build=${buildMs.toFixed(2)} rect=${rectUs.toFixed(2)}µs knn=${knnUs.toFixed(2)}µs ` +
          `coll=${collisionMs.toFixed(2)}ms maj=${row.updateMs.toFixed(2)}ms mem=${(row.memEstBytes / 1024).toFixed(0)}Kio`,
      );
    }
  }
}

mkdirSync('results', { recursive: true });
writeFileSync('results/cellsize.json', JSON.stringify({ n: N, date: new Date().toISOString(), rows }, null, 1));
console.log('Résultats écrits dans results/cellsize.json');
