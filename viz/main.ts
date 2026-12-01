/**
 * Visualisation interactive : simulation animée, affichage de la structure
 * choisie, des collisions détectées et du résultat d'une requête placée sous
 * la souris. Lancement : npm run viz, puis ouvrir http://localhost:5173.
 */
import { generateWorld, type Distribution, type SizeProfile } from '../src/core/scenario.ts';
import type { DebugSink, SpatialIndex } from '../src/core/SpatialIndex.ts';
import type { World } from '../src/core/World.ts';
import { STRUCTURES } from '../src/structures/index.ts';

const COLOR_OBJECT = '#9c9c9c';
const COLOR_COLLISION = '#dc3c3d';
const COLOR_RESULT = '#f47230';
const COLOR_STRUCTURE = '37, 125, 224'; // bleu, en rgb pour moduler l'opacité

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const ui = {
  structure: $<HTMLSelectElement>('structure'),
  showStructure: $<HTMLInputElement>('showStructure'),
  count: $<HTMLInputElement>('count'),
  countLabel: $('countLabel'),
  distribution: $<HTMLSelectElement>('distribution'),
  sizes: $<HTMLSelectElement>('sizes'),
  moving: $<HTMLInputElement>('moving'),
  movingLabel: $('movingLabel'),
  play: $<HTMLButtonElement>('play'),
  regen: $<HTMLButtonElement>('regen'),
  query: $<HTMLSelectElement>('query'),
  qsize: $<HTMLInputElement>('qsize'),
  qsizeLabel: $('qsizeLabel'),
  showCollisions: $<HTMLInputElement>('showCollisions'),
  tUpdate: $('tUpdate'),
  tColl: $('tColl'),
  nPairs: $('nPairs'),
  tQuery: $('tQuery'),
  nQuery: $('nQuery'),
  mem: $('mem'),
};

for (const s of STRUCTURES) {
  const opt = document.createElement('option');
  opt.value = s.id;
  opt.textContent = s.label;
  ui.structure.append(opt);
}
ui.structure.value = 'quadtree';

let world: World;
let index: SpatialIndex;
let seed = 1;
let playing = true;
const mouse = { x: NaN, y: NaN, inside: false };
const pairs: number[] = [];
const results: number[] = [];
let colliding = new Uint8Array(0);

// Transformation monde -> écran (le monde est carré).
const view = { scale: 1, ox: 0, oy: 0 };

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fitView();
}

function fitView(): void {
  if (!world) return;
  const rect = canvas.getBoundingClientRect();
  const margin = 24;
  // Marge basse pour les intervalles projetés du Sweep and Prune.
  const extraBottom = 0.08 * world.height;
  const s = Math.min((rect.width - 2 * margin) / world.width, (rect.height - 2 * margin) / (world.height + extraBottom));
  view.scale = s;
  view.ox = (rect.width - world.width * s) / 2;
  view.oy = margin + extraBottom * s;
}

const sx = (x: number): number => view.ox + x * view.scale;
const sy = (y: number): number => view.oy + y * view.scale;

function rebuildWorld(): void {
  world = generateWorld({
    count: Number(ui.count.value),
    distribution: ui.distribution.value as Distribution,
    sizes: ui.sizes.value as SizeProfile,
    movingFraction: Number(ui.moving.value) / 100,
    seed,
  });
  colliding = new Uint8Array(world.count);
  rebuildIndex();
  fitView();
}

function rebuildIndex(): void {
  const entry = STRUCTURES.find((s) => s.id === ui.structure.value) ?? STRUCTURES[0];
  // Nouvelle structure : les moyennes repartent de zéro.
  avg.update = avg.coll = avg.query = NaN;
  index = entry.create();
  index.build(world);
  ui.mem.textContent = `${(index.memoryBytes() / 1024).toFixed(0)} Kio`;
}

function fmtMs(ms: number): string {
  if (ms >= 1) return `${ms.toFixed(2)} ms`;
  const us = ms * 1000;
  return us < 10 ? `${us.toFixed(1)} µs` : `${us.toFixed(0)} µs`;
}

/**
 * Les navigateurs arrondissent performance.now() (souvent à 0,1 ms) pour des
 * raisons de sécurité. Les temps affichés sont donc lissés par une moyenne
 * glissante exponentielle, et une requête est chronométrée sur une série de
 * répétitions plutôt qu'isolément.
 */
const QUERY_REPEATS = 50;
const SMOOTHING = 0.1;
const avg = { update: NaN, coll: NaN, query: NaN };
function smooth(prev: number, value: number): number {
  return Number.isFinite(prev) ? prev + SMOOTHING * (value - prev) : value;
}

/** Dessine la structure : opacité décroissante avec la profondeur. */
function drawStructure(): void {
  if (!ui.showStructure.checked || !index.debugDraw) return;
  ctx.lineWidth = 1;
  const sink: DebugSink = {
    box(minX, minY, maxX, maxY, depth) {
      ctx.strokeStyle = `rgba(${COLOR_STRUCTURE}, ${Math.max(0.12, 0.6 - depth * 0.05)})`;
      ctx.strokeRect(sx(minX), sy(minY), (maxX - minX) * view.scale, (maxY - minY) * view.scale);
    },
    line(x1, y1, x2, y2, depth) {
      ctx.strokeStyle = `rgba(${COLOR_STRUCTURE}, ${Math.max(0.15, 0.7 - depth * 0.05)})`;
      ctx.beginPath();
      ctx.moveTo(sx(x1), sy(y1));
      ctx.lineTo(sx(x2), sy(y2));
      ctx.stroke();
    },
  };
  index.debugDraw(sink);
}

/** Trace tous les disques d'une même couleur en un seul chemin. */
function drawDiscs(filter: (i: number) => boolean, color: string): void {
  const { x, y, r } = world;
  ctx.fillStyle = color;
  // Légère transparence : la structure reste lisible sous les grands objets.
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  for (let i = 0; i < world.count; i++) {
    if (!filter(i)) continue;
    const rr = Math.max(0.8, r[i] * view.scale);
    ctx.moveTo(sx(x[i]) + rr, sy(y[i]));
    ctx.arc(sx(x[i]), sy(y[i]), rr, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

function runQuery(): number {
  results.length = 0;
  if (!mouse.inside || ui.query.value === 'none') return NaN;
  const size = Number(ui.qsize.value);
  const t0 = performance.now();
  for (let rep = 0; rep < QUERY_REPEATS; rep++) {
    switch (ui.query.value) {
      case 'rect':
        index.queryRect(mouse.x - size, mouse.y - size, mouse.x + size, mouse.y + size, results);
        break;
      case 'circle':
        index.queryCircle(mouse.x, mouse.y, size, results);
        break;
      case 'knn':
        index.nearest(mouse.x, mouse.y, size, results);
        break;
    }
  }
  return (performance.now() - t0) / QUERY_REPEATS;
}

function drawQueryShape(): void {
  if (!mouse.inside || ui.query.value === 'none') return;
  const size = Number(ui.qsize.value);
  ctx.strokeStyle = COLOR_RESULT;
  ctx.lineWidth = 2;
  if (ui.query.value === 'rect') {
    ctx.strokeRect(sx(mouse.x - size), sy(mouse.y - size), 2 * size * view.scale, 2 * size * view.scale);
  } else if (ui.query.value === 'circle') {
    ctx.beginPath();
    ctx.arc(sx(mouse.x), sy(mouse.y), size * view.scale, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const i of results) {
      ctx.moveTo(sx(mouse.x), sy(mouse.y));
      ctx.lineTo(sx(world.x[i]), sy(world.y[i]));
    }
    ctx.stroke();
  }
}

function frame(): void {
  let tUpdate = 0;
  if (playing) {
    world.step();
    const t0 = performance.now();
    index.update();
    tUpdate = performance.now() - t0;
  }
  const t1 = performance.now();
  index.collisions(pairs);
  const tColl = performance.now() - t1;
  colliding.fill(0);
  for (let k = 0; k < pairs.length; k++) colliding[pairs[k]] = 1;
  const tQuery = runQuery();
  const inResult = new Uint8Array(world.count);
  for (const i of results) inResult[i] = 1;

  const rect = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);
  ctx.strokeStyle = '#c2c2c2';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx(0), sy(0), world.width * view.scale, world.height * view.scale);
  drawStructure();
  const showColl = ui.showCollisions.checked;
  drawDiscs((i) => !inResult[i] && !(showColl && colliding[i]), COLOR_OBJECT);
  if (showColl) drawDiscs((i) => !inResult[i] && colliding[i] === 1, COLOR_COLLISION);
  drawDiscs((i) => inResult[i] === 1, COLOR_RESULT);
  drawQueryShape();

  if (playing) avg.update = smooth(avg.update, tUpdate);
  avg.coll = smooth(avg.coll, tColl);
  avg.query = Number.isFinite(tQuery) ? smooth(avg.query, tQuery) : NaN;
  ui.tUpdate.textContent = playing ? fmtMs(avg.update) : 'en pause';
  ui.tColl.textContent = fmtMs(avg.coll);
  ui.nPairs.textContent = String(pairs.length / 2);
  ui.tQuery.textContent = Number.isFinite(avg.query) ? fmtMs(avg.query) : '-';
  ui.nQuery.textContent = Number.isFinite(tQuery) ? String(results.length) : '-';
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ événements

function syncLabels(): void {
  ui.countLabel.textContent = Number(ui.count.value).toLocaleString('fr-FR');
  ui.movingLabel.textContent = `${ui.moving.value} %`;
  ui.qsizeLabel.textContent = ui.query.value === 'knn' ? `k = ${ui.qsize.value}` : `${ui.qsize.value} unités`;
}

ui.structure.addEventListener('change', rebuildIndex);
for (const el of [ui.count, ui.distribution, ui.sizes, ui.moving]) {
  el.addEventListener('change', () => {
    syncLabels();
    rebuildWorld();
  });
}
for (const el of [ui.count, ui.moving, ui.qsize, ui.query]) el.addEventListener('input', syncLabels);
ui.play.addEventListener('click', () => {
  playing = !playing;
  ui.play.textContent = playing ? 'Pause' : 'Lecture';
});
ui.regen.addEventListener('click', () => {
  seed++;
  rebuildWorld();
});
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - rect.left - view.ox) / view.scale;
  mouse.y = (e.clientY - rect.top - view.oy) / view.scale;
  mouse.inside = true;
});
canvas.addEventListener('mouseleave', () => {
  mouse.inside = false;
});
window.addEventListener('resize', resize);

syncLabels();
rebuildWorld();
resize();
requestAnimationFrame(frame);
