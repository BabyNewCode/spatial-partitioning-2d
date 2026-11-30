/**
 * Interface commune à toutes les structures de partitionnement spatial.
 *
 * Sémantique des opérations (identique pour toutes les implémentations,
 * vérifiée par les tests contre la force brute) :
 *  - queryRect / queryCircle : objets dont le disque intersecte la zone ;
 *  - nearest : k objets dont le centre est le plus proche du point, triés par
 *    distance croissante (égalités départagées par identifiant croissant) ;
 *  - collisions : toutes les paires {i, j} de disques qui se touchent ou se
 *    recouvrent, chaque paire une seule fois, rangée sous la forme (min, max).
 */
import type { World } from './World.ts';

/** Récepteur de primitives de dessin, pour la visualisation des structures. */
export interface DebugSink {
  box(minX: number, minY: number, maxX: number, maxY: number, depth: number): void;
  line(x1: number, y1: number, x2: number, y2: number, depth: number): void;
}

export interface SpatialIndex {
  /** Identifiant court (utilisé dans les fichiers de résultats). */
  readonly id: string;
  /** Nom lisible (utilisé dans les figures et l'interface). */
  readonly label: string;

  /** Construit la structure à partir de zéro pour ce monde. */
  build(world: World): void;

  /**
   * Synchronise la structure après un pas de simulation. Les objets déplacés
   * sont listés dans world.moved[0 .. world.movedCount).
   */
  update(): void;

  /** Objets intersectant le rectangle ; le résultat remplace le contenu de `out`. */
  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: number[]): number[];

  /** Objets intersectant le cercle ; le résultat remplace le contenu de `out`. */
  queryCircle(cx: number, cy: number, radius: number, out: number[]): number[];

  /** k plus proches voisins du point ; le résultat remplace le contenu de `out`. */
  nearest(px: number, py: number, k: number, out: number[]): number[];

  /** Paires en collision, à plat : [i0, j0, i1, j1, ...] avec i < j. */
  collisions(out: number[]): number[];

  /** Occupation mémoire estimée de la structure (hors données du monde), en octets. */
  memoryBytes(): number;

  /** Dessine la structure (optionnel). */
  debugDraw?(sink: DebugSink): void;
}

/** Ajoute la paire (i, j) rangée dans l'ordre croissant. */
export function pushPair(out: number[], i: number, j: number): void {
  if (i < j) out.push(i, j);
  else out.push(j, i);
}
