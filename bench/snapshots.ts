/**
 * Captures statiques des structures pour le rapport (docs/figures/structures.svg).
 *
 * Une même scène (amas, tailles variables) est indexée par chaque structure ;
 * on dessine les cellules, nœuds ou plans de coupe, les objets, et en rouge
 * les objets impliqués dans au moins une collision détectée.
 *
 * Usage : npm run snapshots
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { generateWorld } from '../src/core/scenario.ts';
import type { DebugSink } from '../src/core/SpatialIndex.ts';
import { STRUCTURES } from '../src/structures/index.ts';

const world = generateWorld({ count: 1500, distribution: 'clustered', sizes: 'variable', seed: 3, clusterSize: 150 });
const PANEL = 300;
const COLS = 3;
const shown = STRUCTURES.filter((s) => s.id !== 'brute');
const rows = Math.ceil(shown.length / COLS);
const TITLE_H = 70;
const LABEL_H = 22;
const SAP_BAND = 40;
const GAP = 16;
const W = COLS * PANEL + (COLS + 1) * GAP;
const H = TITLE_H + rows * (PANEL + LABEL_H + SAP_BAND + GAP);
const scale = PANEL / world.width;

const parts: string[] = [];
parts.push(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ` +
    `font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" role="img" aria-label="Structures de partitionnement sur une même scène">`,
);
parts.push('<rect width="100%" height="100%" fill="#ffffff"/>');
parts.push('<text x="16" y="24" font-size="16" font-weight="600" fill="#191919">Six structures sur la même scène (1 500 objets en amas, tailles variables)</text>');
parts.push('<text x="16" y="43" font-size="12" fill="#666666">Bleu : cellules, nœuds ou plans de coupe. Rouge : objet en collision. Gris : objet libre.</text>');
parts.push('<g font-size="12" fill="#666666"><circle cx="22" cy="58" r="4" fill="#9c9c9c"/><text x="30" y="62">objet libre</text>' +
  '<circle cx="112" cy="58" r="4" fill="#dc3c3d"/><text x="120" y="62">objet en collision</text>' +
  '<line x1="236" y1="58" x2="252" y2="58" stroke="#257de0" stroke-width="2"/><text x="258" y="62">structure</text></g>');

shown.forEach((entry, k) => {
  const col = k % COLS;
  const row = Math.floor(k / COLS);
  const ox = GAP + col * (PANEL + GAP);
  const oy = TITLE_H + row * (PANEL + LABEL_H + SAP_BAND + GAP) + LABEL_H;
  const index = entry.create();
  index.build(world);
  const pairs = index.collisions([]);
  const hit = new Uint8Array(world.count);
  for (const i of pairs) hit[i] = 1;

  const sx = (x: number): number => ox + x * scale;
  const sy = (y: number): number => oy + y * scale;
  parts.push(`<text x="${ox}" y="${oy - 7}" font-size="13" font-weight="600" fill="#191919">${entry.label} : ${pairs.length / 2} paires</text>`);
  parts.push(`<rect x="${ox}" y="${oy}" width="${PANEL}" height="${PANEL}" fill="none" stroke="#c2c2c2"/>`);
  const g: string[] = [];
  const sink: DebugSink = {
    box(minX, minY, maxX, maxY, depth) {
      const a = Math.max(0.15, 0.6 - depth * 0.06).toFixed(2);
      g.push(`<rect x="${sx(minX).toFixed(1)}" y="${sy(minY).toFixed(1)}" width="${((maxX - minX) * scale).toFixed(1)}" height="${((maxY - minY) * scale).toFixed(1)}" fill="none" stroke="#257de0" stroke-opacity="${a}" stroke-width="0.8"/>`);
    },
    line(x1, y1, x2, y2, depth) {
      const a = Math.max(0.35, 0.8 - depth * 0.05).toFixed(2);
      // Les intervalles du SAP sont projetés sous le monde, dans une bande dédiée.
      const yy1 = y1 < 0 ? oy + PANEL + 6 + (-y1 - 2) * 1.6 : sy(y1);
      const yy2 = y2 < 0 ? oy + PANEL + 6 + (-y2 - 2) * 1.6 : sy(y2);
      g.push(`<line x1="${sx(x1).toFixed(1)}" y1="${yy1.toFixed(1)}" x2="${sx(x2).toFixed(1)}" y2="${yy2.toFixed(1)}" stroke="#257de0" stroke-opacity="${a}" stroke-width="0.8"/>`);
    },
  };
  index.debugDraw?.(sink);
  // Découpage au panneau (bande du SAP comprise) : rien ne déborde chez le voisin.
  parts.push(`<clipPath id="clip${k}"><rect x="${ox}" y="${oy}" width="${PANEL}" height="${PANEL + SAP_BAND}"/></clipPath>`);
  parts.push(`<g clip-path="url(#clip${k})">${g.join('')}</g>`);
  const discs: string[] = [];
  for (let i = 0; i < world.count; i++) {
    const r = Math.max(0.9, world.r[i] * scale);
    discs.push(`<circle cx="${sx(world.x[i]).toFixed(1)}" cy="${sy(world.y[i]).toFixed(1)}" r="${r.toFixed(1)}" fill="${hit[i] ? '#dc3c3d' : '#9c9c9c'}" fill-opacity="0.8"/>`);
  }
  parts.push(`<g clip-path="url(#clip${k})">${discs.join('')}</g>`);
});
parts.push('</svg>');
mkdirSync('docs/figures', { recursive: true });
writeFileSync('docs/figures/structures.svg', parts.join('\n'));
console.log('Capture écrite dans docs/figures/structures.svg');
