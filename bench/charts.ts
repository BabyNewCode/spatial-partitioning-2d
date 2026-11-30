/**
 * Génère les figures SVG du rapport (docs/figures) et un résumé chiffré
 * (results/summary.md) à partir des fichiers JSON produits par le banc.
 *
 * Choix de représentation :
 *  - petits multiples, un panneau par scénario, une seule échelle par panneau ;
 *  - axes log-log pour lire directement l'ordre de croissance (une pente de 1
 *    correspond à O(n), une pente de 2 à O(n²)) ;
 *  - couleurs catégorielles dans un ordre fixe, la force brute en gris
 *    neutre (référence) ; légende toujours présente ; une infobulle par point.
 *
 * Usage : npm run charts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ResultRow } from './run.ts';

const FIG_DIR = 'docs/figures';
mkdirSync(FIG_DIR, { recursive: true });

// ------------------------------------------------------------ palette

const INK = '#191919';
const INK_2 = '#666666';
const GRID = '#e7e7e7';
const AXIS = '#c2c2c2';
const SURFACE = '#ffffff';

/** Couleur par structure : suit l'entité, jamais son rang. */
const COLORS: Record<string, string> = {
  brute: '#9c9c9c',
  grid: '#257de0',
  hash: '#f47230',
  quadtree: '#00b894',
  kdtree: '#f2a600',
  bvh: '#ee7fac',
  sap: '#008a17',
};
const ORDER = ['brute', 'grid', 'hash', 'quadtree', 'kdtree', 'bvh', 'sap'];
const LABELS: Record<string, string> = {
  brute: 'Force brute',
  grid: 'Grille uniforme',
  hash: 'Spatial hash',
  quadtree: 'Quadtree lâche',
  kdtree: 'Kd-tree',
  bvh: 'BVH dynamique',
  sap: 'Sweep and Prune',
};

const SCENARIOS = [
  { distribution: 'uniform', sizes: 'homogeneous', title: 'Uniforme, tailles homogènes' },
  { distribution: 'uniform', sizes: 'variable', title: 'Uniforme, tailles variables' },
  { distribution: 'clustered', sizes: 'homogeneous', title: 'Amas, tailles homogènes' },
  { distribution: 'clustered', sizes: 'variable', title: 'Amas, tailles variables' },
] as const;

// ------------------------------------------------------------ outils SVG

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtNum(v: number): string {
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  if (v >= 1) return String(Number(v.toPrecision(3)));
  return String(Number(v.toPrecision(2)));
}

/** Graduations « propres » d'un axe log : 1, 2, 5 x 10^k dans l'intervalle. */
function logTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  const lo = Math.floor(Math.log10(min));
  const hi = Math.ceil(Math.log10(max));
  const span = hi - lo;
  const mult = span > 4 ? [1] : span > 2 ? [1, 3] : [1, 2, 5];
  for (let e = lo; e <= hi; e++) {
    for (const m of mult) {
      const v = m * 10 ** e;
      if (v >= min * 0.999 && v <= max * 1.001) ticks.push(v);
    }
  }
  return ticks;
}

interface Series {
  id: string;
  points: { x: number; y: number }[];
}

interface Panel {
  title: string;
  series: Series[];
}

interface ChartSpec {
  file: string;
  title: string;
  subtitle: string;
  yLabel: string;
  xLabel: string;
  panels: Panel[];
  xLog?: boolean;
  yLog?: boolean;
  /** Graduations imposées sur x (sinon automatiques). */
  xTicks?: number[];
  xFormat?: (v: number) => string;
  yUnit: string;
  columns?: number;
  /** Ligne de référence horizontale (ex. budget d'une image), avec son libellé. */
  refY?: { value: number; label: string };
}

function renderChart(spec: ChartSpec): void {
  const cols = spec.columns ?? 2;
  const rowsN = Math.ceil(spec.panels.length / cols);
  const pw = 340;
  const ph = 230;
  const m = { l: 58, r: 14, t: 28, b: 42 };
  const gapX = 18;
  const gapY = 16;
  const ids = ORDER.filter((id) => spec.panels.some((p) => p.series.some((s) => s.id === id && s.points.length > 0)));
  const headerH = 78;
  const width = cols * (pw + m.l + m.r) + (cols - 1) * gapX + 20;
  const height = headerH + rowsN * (ph + m.t + m.b) + (rowsN - 1) * gapY + 10;
  const xLog = spec.xLog ?? true;
  const yLog = spec.yLog ?? true;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
      `font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" role="img" aria-label="${esc(spec.title)}">`,
  );
  out.push(`<title>${esc(spec.title)}</title>`);
  out.push(`<rect width="100%" height="100%" fill="${SURFACE}"/>`);
  out.push(`<text x="10" y="22" font-size="16" font-weight="600" fill="${INK}">${esc(spec.title)}</text>`);
  out.push(`<text x="10" y="41" font-size="12" fill="${INK_2}">${esc(spec.subtitle)}</text>`);

  // Légende sur une ligne, sous le titre.
  let lx = 10;
  for (const id of ids) {
    out.push(`<line x1="${lx}" y1="60" x2="${lx + 16}" y2="60" stroke="${COLORS[id]}" stroke-width="2" stroke-linecap="round"/>`);
    out.push(`<circle cx="${lx + 8}" cy="60" r="4" fill="${COLORS[id]}" stroke="${SURFACE}" stroke-width="2"/>`);
    out.push(`<text x="${lx + 22}" y="64" font-size="12" fill="${INK_2}">${esc(LABELS[id])}</text>`);
    lx += 30 + LABELS[id].length * 6.6;
  }

  spec.panels.forEach((panel, pi) => {
    const col = pi % cols;
    const row = Math.floor(pi / cols);
    const ox = 10 + col * (pw + m.l + m.r + gapX) + m.l;
    const oy = headerH + row * (ph + m.t + m.b + gapY) + m.t;
    const pts = panel.series.flatMap((s) => s.points).filter((p) => Number.isFinite(p.y) && (!yLog || p.y > 0));
    if (pts.length === 0) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    let xMin = Math.min(...xs);
    let xMax = Math.max(...xs);
    let yMin = Math.min(...ys);
    let yMax = Math.max(...ys);
    if (yLog) {
      yMin = 10 ** Math.floor(Math.log10(yMin));
      yMax = 10 ** Math.ceil(Math.log10(yMax));
    } else {
      yMin = 0;
      yMax = yMax * 1.1;
    }
    if (!xLog) {
      const pad = (xMax - xMin) * 0.04;
      xMin -= pad;
      xMax += pad;
    }
    const sx = (v: number): number =>
      xLog
        ? ox + ((Math.log10(v) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin))) * pw
        : ox + ((v - xMin) / (xMax - xMin)) * pw;
    const sy = (v: number): number =>
      yLog
        ? oy + ph - ((Math.log10(v) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin))) * ph
        : oy + ph - ((v - yMin) / (yMax - yMin)) * ph;

    out.push(`<text x="${ox}" y="${oy - 10}" font-size="13" font-weight="600" fill="${INK}">${esc(panel.title)}</text>`);
    // Grille horizontale et graduations y.
    const yt = yLog ? logTicks(yMin, yMax) : niceLinearTicks(yMax);
    for (const t of yt) {
      const y = sy(t);
      out.push(`<line x1="${ox}" y1="${y}" x2="${ox + pw}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`);
      out.push(`<text x="${ox - 6}" y="${y + 4}" font-size="11" fill="${INK_2}" text-anchor="end">${fmtNum(t)}</text>`);
    }
    // Graduations x.
    const xt = spec.xTicks ?? (xLog ? logTicks(xMin, xMax) : niceLinearTicks(xMax));
    const xf = spec.xFormat ?? fmtNum;
    for (const t of xt) {
      if (t < xMin * 0.999 || t > xMax * 1.001) continue;
      const x = sx(t);
      out.push(`<line x1="${x}" y1="${oy + ph}" x2="${x}" y2="${oy + ph + 4}" stroke="${AXIS}" stroke-width="1"/>`);
      out.push(`<text x="${x}" y="${oy + ph + 17}" font-size="11" fill="${INK_2}" text-anchor="middle">${xf(t)}</text>`);
    }
    out.push(`<line x1="${ox}" y1="${oy + ph}" x2="${ox + pw}" y2="${oy + ph}" stroke="${AXIS}" stroke-width="1"/>`);
    out.push(`<text x="${ox + pw / 2}" y="${oy + ph + 34}" font-size="11" fill="${INK_2}" text-anchor="middle">${esc(spec.xLabel)}</text>`);
    out.push(
      `<text x="${ox - 44}" y="${oy + ph / 2}" font-size="11" fill="${INK_2}" text-anchor="middle" ` +
        `transform="rotate(-90 ${ox - 44} ${oy + ph / 2})">${esc(spec.yLabel)}</text>`,
    );

    // Ligne de référence (annotation), sous les séries.
    if (spec.refY && spec.refY.value >= yMin && spec.refY.value <= yMax) {
      const y = sy(spec.refY.value);
      out.push(`<line x1="${ox}" y1="${y}" x2="${ox + pw}" y2="${y}" stroke="${INK_2}" stroke-width="1"/>`);
      out.push(`<text x="${ox + 4}" y="${y - 4}" font-size="11" fill="${INK_2}">${esc(spec.refY.label)}</text>`);
    }
    // Séries : lignes 2 px puis marqueurs cerclés de la couleur du fond.
    for (const id of ids) {
      const s = panel.series.find((q) => q.id === id);
      if (!s) continue;
      const p = s.points.filter((q) => Number.isFinite(q.y) && (!yLog || q.y > 0));
      if (p.length === 0) continue;
      const d = p.map((q, k) => `${k === 0 ? 'M' : 'L'}${sx(q.x).toFixed(1)},${sy(q.y).toFixed(1)}`).join(' ');
      out.push(`<path d="${d}" fill="none" stroke="${COLORS[id]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      for (const q of p) {
        out.push(
          `<circle cx="${sx(q.x).toFixed(1)}" cy="${sy(q.y).toFixed(1)}" r="4" fill="${COLORS[id]}" stroke="${SURFACE}" stroke-width="2">` +
            `<title>${esc(LABELS[id])} : ${xf(q.x)} → ${fmtValue(q.y)} ${esc(spec.yUnit)}</title></circle>`,
        );
      }
    }
  });
  out.push('</svg>');
  writeFileSync(`${FIG_DIR}/${spec.file}`, out.join('\n'));
}

function niceLinearTicks(max: number): number[] {
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? raw;
  const t: number[] = [];
  for (let v = 0; v <= max * 1.0001; v += step) t.push(Number(v.toPrecision(6)));
  return t;
}

function fmtValue(v: number): string {
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  if (v >= 1) return v.toFixed(2);
  return v.toPrecision(2);
}

// ------------------------------------------------------------ données

function load<T>(path: string): T | null {
  if (!existsSync(path)) {
    console.warn(`(absent) ${path}`);
    return null;
  }
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const bench = load<{ meta: Record<string, unknown>; rows: ResultRow[] }>('results/benchmark.json');
const cells = load<{ n: number; rows: Record<string, number | string>[] }>('results/cellsize.json');

const N_TICKS = [500, 1000, 2000, 5000, 10000, 20000, 50000];

function mainPanels(metric: (r: ResultRow) => number, exclude: string[] = []): Panel[] {
  if (!bench) return [];
  return SCENARIOS.map((sc) => ({
    title: sc.title,
    series: ORDER.filter((id) => !exclude.includes(id)).map((id) => ({
      id,
      points: bench.rows
        .filter((r) => r.experiment === 'main' && r.distribution === sc.distribution && r.sizes === sc.sizes && r.structure === id)
        .sort((a, b) => a.n - b.n)
        .map((r) => ({ x: r.n, y: metric(r) })),
    })),
  }));
}

/** Pente de la régression linéaire de log(y) sur log(n) : exposant de croissance. */
function slope(points: { x: number; y: number }[]): number {
  const p = points.filter((q) => q.y > 0 && Number.isFinite(q.y));
  if (p.length < 2) return NaN;
  const lx = p.map((q) => Math.log(q.x));
  const ly = p.map((q) => Math.log(q.y));
  const mx = lx.reduce((a, b) => a + b, 0) / p.length;
  const my = ly.reduce((a, b) => a + b, 0) / p.length;
  let num = 0;
  let den = 0;
  for (let k = 0; k < p.length; k++) {
    num += (lx[k] - mx) * (ly[k] - my);
    den += (lx[k] - mx) ** 2;
  }
  return num / den;
}

if (bench) {
  const common = { xLabel: "Nombre d'objets (échelle log)", xTicks: N_TICKS };
  const charts: ChartSpec[] = [
    {
      ...common, file: 'build.svg', title: 'Temps de construction',
      subtitle: 'Médiane de plusieurs constructions complètes, en millisecondes (log-log)',
      yLabel: 'ms', yUnit: 'ms', panels: mainPanels((r) => r.buildMs, ['brute']),
    },
    {
      ...common, file: 'query-rect.svg', title: 'Requête rectangle (20 x 20)',
      subtitle: 'Temps moyen par requête, en microsecondes, requêtes centrées sur des objets',
      yLabel: 'µs / requête', yUnit: 'µs', panels: mainPanels((r) => r.rectUs),
    },
    {
      ...common, file: 'query-circle.svg', title: 'Requête cercle (rayon 10)',
      subtitle: 'Temps moyen par requête, en microsecondes',
      yLabel: 'µs / requête', yUnit: 'µs', panels: mainPanels((r) => r.circleUs),
    },
    {
      ...common, file: 'query-knn.svg', title: 'k plus proches voisins (k = 10)',
      subtitle: 'Temps moyen par requête, en microsecondes',
      yLabel: 'µs / requête', yUnit: 'µs', panels: mainPanels((r) => r.knnUs),
    },
    {
      ...common, file: 'collisions.svg', title: 'Détection de toutes les collisions (scène statique)',
      subtitle: 'Temps pour obtenir toutes les paires en contact, en millisecondes (log-log)',
      yLabel: 'ms', yUnit: 'ms', panels: mainPanels((r) => r.collisionMs),
    },
    {
      ...common, file: 'update.svg', title: 'Mise à jour après un pas de simulation (100 % mobiles)',
      subtitle: 'Médiane par image, en millisecondes ; la force brute n\'a rien à mettre à jour',
      yLabel: 'ms / image', yUnit: 'ms', panels: mainPanels((r) => r.updateMs, ['brute']),
    },
    {
      ...common, file: 'frame.svg', title: 'Coût d\'une image dynamique : mise à jour + collisions',
      subtitle: 'Médiane par image, en millisecondes ; 16,7 ms = budget d\'une image à 60 i/s',
      yLabel: 'ms / image', yUnit: 'ms', panels: mainPanels((r) => r.frameMs),
      refY: { value: 1000 / 60, label: 'budget 60 i/s (16,7 ms)' },
    },
    {
      ...common, file: 'memory.svg', title: 'Occupation mémoire par objet (estimation analytique)',
      subtitle: 'Octets de structure par objet, hors données du monde (axe y linéaire)',
      yLabel: 'octets / objet', yUnit: 'o/objet', yLog: false,
      panels: mainPanels((r) => r.memEstBytes / r.n, ['brute']),
    },
  ];
  for (const c of charts) renderChart(c);

  // Expérience mobilité : coût de mise à jour selon la part d'objets mobiles.
  const mob = bench.rows.filter((r) => r.experiment === 'mobility');
  const FRACTIONS = [0, 0.1, 0.5, 1];
  if (mob.length > 0) {
    const mobN = mob[0].n;
    const panels: Panel[] = [SCENARIOS[0], SCENARIOS[3]].map((sc) => ({
      title: sc.title,
      series: ORDER.filter((id) => id !== 'brute').map((id) => ({
        id,
        points: mob
          .filter((r) => r.distribution === sc.distribution && r.sizes === sc.sizes && r.structure === id)
          .sort((a, b) => a.movingFraction - b.movingFraction)
          // Axe ordinal : les quatre proportions sont équidistantes.
          .map((r) => ({ x: FRACTIONS.indexOf(r.movingFraction), y: Math.max(r.updateMs, 1e-4) })),
      })),
    }));
    renderChart({
      file: 'mobility.svg', title: `Coût de mise à jour selon la part d'objets mobiles (N = ${mobN})`,
      subtitle: 'Médiane par image, en millisecondes (axe y log) ; 0 % = scène figée',
      xLabel: "Part d'objets mobiles (%)", yLabel: 'ms / image', yUnit: 'ms', xLog: false,
      xTicks: [0, 1, 2, 3], xFormat: (v) => `${Math.round(FRACTIONS[v] * 100)} %`, panels,
    });
  }
}

if (cells) {
  // Balayage de taille de cellule : grille (bleu) et hash (orange).
  const metricPanels = (metric: string): Panel[] =>
    SCENARIOS.map((sc) => ({
      title: sc.title,
      series: ['grid', 'hash'].map((id) => ({
        id,
        points: cells.rows
          .filter((r) => r.distribution === sc.distribution && r.sizes === sc.sizes && r.structure === id && r.factor !== 'auto')
          .map((r) => ({ x: r.factor as number, y: r[metric] as number })),
      })),
    }));
  const common = {
    xLabel: 'Taille de cellule, en diamètres moyens (log)', xTicks: [0.5, 1, 2, 4, 8, 16],
    xFormat: (v: number) => `${v}`,
  };
  renderChart({
    ...common, file: 'cellsize-collisions.svg',
    title: `Taille de cellule et détection des collisions (N = ${cells.n})`,
    subtitle: 'Temps de détection de toutes les paires, en millisecondes (log-log)',
    yLabel: 'ms', yUnit: 'ms', panels: metricPanels('collisionMs'),
  });
  renderChart({
    ...common, file: 'cellsize-query.svg',
    title: `Taille de cellule et requête rectangle (N = ${cells.n})`,
    subtitle: 'Temps moyen par requête 20 x 20, en microsecondes (log-log)',
    yLabel: 'µs / requête', yUnit: 'µs', panels: metricPanels('rectUs'),
  });
}

// ------------------------------------------------------------ résumé chiffré

if (bench) {
  const lines: string[] = [];
  const meta = bench.meta as Record<string, unknown>;
  lines.push('# Résumé chiffré des mesures', '');
  lines.push(`Généré par \`npm run charts\` à partir de \`results/benchmark.json\`.`, '');
  lines.push(
    `Machine : ${meta.cpu} (${meta.cores} cœurs logiques), ${meta.totalMemGiB} Gio, ${meta.platform}, Node ${meta.node}. ` +
      `Campagne du ${String(meta.date).slice(0, 10)}, durée ${meta.durationS} s.`,
    '',
  );
  const metrics: [string, keyof ResultRow, number][] = [
    ['Construction (ms)', 'buildMs', 2],
    ['Rectangle (µs)', 'rectUs', 2],
    ['Cercle (µs)', 'circleUs', 2],
    ['kNN k=10 (µs)', 'knnUs', 2],
    ['Collisions (ms)', 'collisionMs', 2],
    ['Mise à jour (ms/image)', 'updateMs', 3],
    ['Image dyn. (ms)', 'frameMs', 2],
  ];
  const sizes = [...new Set(bench.rows.filter((r) => r.experiment === 'main').map((r) => r.n))].sort((a, b) => a - b);
  const nMax = sizes[sizes.length - 1];
  for (const sc of SCENARIOS) {
    const rows = bench.rows.filter((r) => r.experiment === 'main' && r.distribution === sc.distribution && r.sizes === sc.sizes);
    for (const n of [nMax]) {
      lines.push(`## ${sc.title}, N = ${n}`, '');
      const pairs = rows.find((r) => r.n === n)?.pairs;
      lines.push(`Paires en collision : ${pairs}.`, '');
      lines.push('| Structure | ' + metrics.map((mm) => mm[0]).join(' | ') + ' | Mémoire est. (Kio) | Mémoire tas (Kio) |');
      lines.push('|---|' + metrics.map(() => '---:').join('|') + '|---:|---:|');
      for (const id of ORDER) {
        const r = rows.find((q) => q.n === n && q.structure === id);
        if (!r) continue;
        lines.push(
          `| ${LABELS[id]} | ` +
            metrics.map(([, k, dg]) => fmtCell(r[k] as number, dg)).join(' | ') +
            ` | ${fmtCell(r.memEstBytes / 1024, 0)} | ${fmtCell(r.memHeapBytes / 1024, 0)} |`,
        );
      }
      lines.push('');
    }
    // Exposants de croissance mesurés (pente log-log, N de 2 000 à N max).
    lines.push(`### Exposants mesurés (pente log-log, ${sc.title.toLowerCase()}, N ≥ 2 000)`, '');
    lines.push('| Structure | Construction | Rectangle | kNN | Collisions | Mise à jour |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    for (const id of ORDER) {
      const pts = (k: keyof ResultRow): { x: number; y: number }[] =>
        rows.filter((r) => r.structure === id && r.n >= 2000).map((r) => ({ x: r.n, y: r[k] as number }));
      const sl = (k: keyof ResultRow): string => fmtCell(slope(pts(k)), 2);
      lines.push(`| ${LABELS[id]} | ${id === 'brute' ? '-' : sl('buildMs')} | ${sl('rectUs')} | ${sl('knnUs')} | ${sl('collisionMs')} | ${id === 'brute' ? '-' : sl('updateMs')} |`);
    }
    lines.push('');
  }
  // Statistiques de forme.
  lines.push('## Statistiques internes (N max, uniforme homogène)', '');
  for (const r of bench.rows.filter((q) => q.experiment === 'main' && q.n === nMax && q.distribution === 'uniform' && q.sizes === 'homogeneous')) {
    if (Object.keys(r.extra).length > 0) lines.push(`- ${r.label} : ${JSON.stringify(r.extra)}`);
  }
  lines.push('');
  const mob = bench.rows.filter((r) => r.experiment === 'mobility');
  if (mob.length > 0) {
    lines.push(`## Mobilité (N = ${mob[0].n}) : mise à jour en ms par image`, '');
    for (const sc of [SCENARIOS[0], SCENARIOS[3]]) {
      lines.push(`### ${sc.title}`, '');
      lines.push('| Structure | 0 % | 10 % | 50 % | 100 % |');
      lines.push('|---|---:|---:|---:|---:|');
      for (const id of ORDER) {
        const rs = mob.filter((r) => r.structure === id && r.distribution === sc.distribution && r.sizes === sc.sizes)
          .sort((a, b) => a.movingFraction - b.movingFraction);
        if (rs.length === 0) continue;
        lines.push(`| ${LABELS[id]} | ${rs.map((r) => fmtCell(r.updateMs, 3)).join(' | ')} |`);
      }
      lines.push('');
    }
  }
  if (cells) {
    lines.push(`## Taille de cellule (N = ${cells.n}) : collisions en ms`, '');
    lines.push('| Scénario | Structure | ' + [0.5, 1, 1.5, 2, 3, 4, 8, 16].map((f) => `${f} d`).join(' | ') + ' | auto |');
    lines.push('|---|---|' + Array(9).fill('---:').join('|') + '|');
    for (const sc of SCENARIOS) {
      for (const id of ['grid', 'hash']) {
        const rs = cells.rows.filter((r) => r.distribution === sc.distribution && r.sizes === sc.sizes && r.structure === id);
        lines.push(`| ${sc.title} | ${LABELS[id]} | ${rs.map((r) => fmtCell(r.collisionMs as number, 2)).join(' | ')} |`);
      }
    }
    lines.push('');
    const auto = cells.rows.filter((r) => r.factor === 'auto' && r.structure === 'grid');
    lines.push('Taille automatique retenue : ' + auto.map((r) => `${r.distribution}/${r.sizes} = ${(r.cellSize as number).toFixed(2)}`).join(', ') + '.', '');
  }
  writeFileSync('results/summary.md', lines.join('\n'));
}

function fmtCell(v: number, digits: number): string {
  return Number.isFinite(v) ? v.toFixed(digits) : '-';
}

console.log(`Figures écrites dans ${FIG_DIR}/, résumé dans results/summary.md`);
