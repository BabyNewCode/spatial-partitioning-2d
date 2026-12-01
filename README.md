# Partitionnement spatial pour le jeu vidéo

[![CI](https://github.com/BabyNewCode/spatial-partitioning-2d/actions/workflows/ci.yml/badge.svg)](https://github.com/BabyNewCode/spatial-partitioning-2d/actions/workflows/ci.yml)

Implémentation et comparaison de sept structures de partitionnement spatial dans un monde 2D : force brute, grille uniforme, spatial hashing, quadtree lâche, kd-tree, BVH dynamique et Sweep and Prune. Chaque structure sait trouver les objets d'une zone (rectangle ou cercle), les k plus proches voisins d'un point, toutes les paires en collision, et se mettre à jour quand les objets bougent.

![Les six structures sur une même scène](docs/figures/structures.svg)

## Livrables

| Document | Contenu |
|---|---|
| [docs/RAPPORT.md](docs/RAPPORT.md) | Rapport d'analyse : protocole, mesures, confrontation à la théorie, recommandations par type de jeu |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Choix techniques, structures de données, complexités, organisation du code |
| [results/summary.md](results/summary.md) | Tableaux chiffrés générés à partir des mesures |
| [results/](results/) | Mesures brutes (JSON, CSV) |

## Vérifier le projet en 2 minutes

```bash
npm install
npm test                                                       # 97 tests verts
npm run viz                                                    # puis http://localhost:5173
npm run bench:quick -- --sizes=10000 --only=brute,grid,kdtree  # ~20 s
```

La dernière commande compare la force brute, la grille et le kd-tree sur des scènes de 10 000 objets. Sur la ligne `coll`, la force brute met environ 170 ms à trouver toutes les collisions, la grille moins d'une demi-milliseconde, et toutes deux trouvent le même nombre de paires. Dans la visualisation, mettre la simulation en pause puis changer de structure montre que les sept structures trouvent exactement les mêmes paires.

## Installation

Prérequis : **Node.js 22.18 ou plus récent** (les benchmarks utilisent le retrait natif des types TypeScript) et npm.

```bash
npm install
```

## Utilisation

| Commande | Effet |
|---|---|
| `npm test` | Lance les 97 tests (conformité de chaque structure à la force brute, cas limites, invariants) |
| `npm run typecheck` | Vérifie les types (TypeScript strict) |
| `npm run viz` | Lance la visualisation interactive sur http://localhost:5173 |
| `npm run bench` | Campagne de mesures complète (environ 15 min), écrit `results/benchmark.json` et `.csv` |
| `npm run bench:quick` | Version réduite (N ≤ 5 000, environ 1 min), écrit `results/benchmark-quick.json` |
| `npm run bench:cellsize` | Balayage de la taille de cellule de la grille et du hash, écrit `results/cellsize.json` |
| `npm run charts` | Régénère les figures de `docs/figures/` et `results/summary.md` |
| `npm run snapshots` | Régénère la capture `docs/figures/structures.svg` |

Le banc accepte des options : `--sizes=500,5000` pour choisir les tailles, `--only=grid,bvh` pour restreindre les structures, `--out=chemin.json` pour le fichier de sortie. Exemple : `npm run bench -- --sizes=10000 --only=grid,kdtree`.

### Visualisation

`npm run viz` ouvre une page où l'on choisit la structure, le nombre d'objets (jusqu'à 20 000), la répartition, le profil de tailles et la part d'objets mobiles. La structure est dessinée en bleu (cellules occupées, nœuds, plans de coupe, boîtes), les objets en collision en rouge, et une requête (rectangle, cercle ou k plus proches voisins) suit la souris. Le panneau affiche le temps de la mise à jour, de la détection des collisions et de la requête, lissés par une moyenne glissante (le chronomètre des navigateurs est arrondi à 0,1 ms ; une requête est donc mesurée sur 50 répétitions). En pause, changer de structure permet de vérifier que toutes trouvent le même nombre de paires.

### Utiliser une structure dans du code

```ts
import { generateWorld } from './src/core/scenario.ts';
import { LooseQuadtree } from './src/structures/index.ts';

const world = generateWorld({ count: 10000, distribution: 'clustered', sizes: 'variable' });
const index = new LooseQuadtree();
index.build(world);

const pairs = index.collisions([]);            // [i0, j0, i1, j1, ...]
const nearby = index.queryCircle(100, 100, 15, []);
const closest = index.nearest(100, 100, 5, []);

world.step();    // un pas de simulation
index.update();  // synchronisation incrémentale
```

## Architecture

```
src/core/         monde, générateur de scènes, interface SpatialIndex, géométrie, tas
src/structures/   les sept structures + registre
tests/            tests Vitest
bench/            banc de mesure, figures, captures
viz/              visualisation web (Vite + canvas)
docs/             analyse du sujet, architecture, rapport, figures
results/          mesures brutes et résumé
```

Toutes les structures implémentent la même interface ([src/core/SpatialIndex.ts](src/core/SpatialIndex.ts)) et lisent les positions dans un monde rangé en structure de tableaux ([src/core/World.ts](src/core/World.ts)). Le détail des choix (quadtree lâche plutôt que classique, cellule propriétaire pour dédoublonner les paires, boîtes élargies du BVH, tri par insertion du Sweep and Prune) est dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Résultats

Mesures sur un Intel Core i5-1035G1, Node.js 22.19, densité constante de 0,05 objet par unité². Les chiffres complets et leur analyse sont dans le [rapport](docs/RAPPORT.md) et dans [results/summary.md](results/summary.md).

Coût d'une image dynamique (tous les objets bougent : mise à jour puis détection de toutes les collisions), en millisecondes :

| N = 50 000 | Force brute | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|---:|
| Uniforme, tailles homogènes | 4 316 | **4,5** | 8,7 | 16,8 | 26,9 | 87,5 | 45,2 |
| Amas, tailles variables | 4 292 | **30,9** | 31,0 | 52,4 | 52,7 | 142,2 | 81,8 |

Requêtes sur une scène statique (uniforme, tailles homogènes, N = 50 000), en microsecondes :

| | Force brute | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|---:|
| Rectangle 20 x 20 | 648 | **1,6** | 3,6 | 5,1 | 2,0 | 10,3 | 15,7 |
| 10 plus proches voisins | 358 | 2,3 | 3,3 | 4,1 | **1,9** | 33,5 | 19,3 |

![Coût d'une image dynamique](docs/figures/frame.svg)

En bref : la **grille uniforme** est la meilleure pour des objets mobiles dans tous les scénarios testés, le **kd-tree** est le plus rapide en plus proches voisins mais sa reconstruction (20 ms à 50 000 objets) l'exclut des scènes dynamiques, le **quadtree lâche** est un compromis sans réglage, et la **force brute** suffit sous un millier d'objets. Le **Sweep and Prune** croît en O(n^1,5) dans un monde carré, ce que la théorie explique (projection sur un seul axe).

## Références

- J. L. Bentley (1975), *Multidimensional binary search trees used for associative searching*, Communications of the ACM 18(9).
- R. A. Finkel, J. L. Bentley (1974), *Quad trees: a data structure for retrieval on composite keys*, Acta Informatica 4.
- J. D. Cohen, M. C. Lin, D. Manocha, M. Ponamgi (1995), *I-COLLIDE: an interactive and exact collision detection system for large-scale environments*, Symposium on Interactive 3D Graphics.
- M. Teschner, B. Heidelberger, M. Müller, D. Pomeranets, M. Gross (2003), *Optimized Spatial Hashing for Collision Detection of Deformable Objects*, Vision, Modeling, and Visualization.
- T. Karras (2012), *Maximizing Parallelism in the Construction of BVHs, Octrees, and k-d Trees*, High Performance Graphics.
