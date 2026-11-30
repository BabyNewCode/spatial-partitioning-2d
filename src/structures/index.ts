/**
 * Registre des structures disponibles : utilisé par les tests, le banc de
 * mesure et la visualisation pour itérer sur toutes les implémentations.
 */
import type { SpatialIndex } from '../core/SpatialIndex.ts';
import { BruteForce } from './BruteForce.ts';
import { DynamicBVH } from './DynamicBVH.ts';
import { KdTree } from './KdTree.ts';
import { LooseQuadtree } from './LooseQuadtree.ts';
import { SpatialHash } from './SpatialHash.ts';
import { SweepAndPrune } from './SweepAndPrune.ts';
import { UniformGrid } from './UniformGrid.ts';

export interface StructureEntry {
  id: string;
  label: string;
  create: () => SpatialIndex;
}

export const STRUCTURES: StructureEntry[] = [
  { id: 'brute', label: 'Force brute', create: () => new BruteForce() },
  { id: 'grid', label: 'Grille uniforme', create: () => new UniformGrid() },
  { id: 'hash', label: 'Spatial hash', create: () => new SpatialHash() },
  { id: 'quadtree', label: 'Quadtree lâche', create: () => new LooseQuadtree() },
  { id: 'kdtree', label: 'Kd-tree', create: () => new KdTree() },
  { id: 'bvh', label: 'BVH dynamique', create: () => new DynamicBVH() },
  { id: 'sap', label: 'Sweep and Prune', create: () => new SweepAndPrune() },
];

export { BruteForce, DynamicBVH, KdTree, LooseQuadtree, SpatialHash, SweepAndPrune, UniformGrid };
