# Résumé chiffré des mesures

Généré par `npm run charts` à partir de `results/benchmark.json`.

Machine : Intel(R) Core(TM) i5-1035G1 CPU @ 1.00GHz (8 cœurs logiques), 12 Gio, win32 10.0.26200, Node v22.19.0. Campagne du 2026-11-30, durée 922 s.

## Uniforme, tailles homogènes, N = 50000

Paires en collision : 15752.

| Structure | Construction (ms) | Rectangle (µs) | Cercle (µs) | kNN k=10 (µs) | Collisions (ms) | Mise à jour (ms/image) | Image dyn. (ms) | Mémoire est. (Kio) | Mémoire tas (Kio) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Force brute | 0.00 | 648.13 | 185.71 | 357.75 | 4594.20 | 0.002 | 4316.34 | 0 | 1 |
| Grille uniforme | 3.01 | 1.64 | 1.32 | 2.28 | 3.07 | 1.686 | 4.53 | 2244 | 3495 |
| Spatial hash | 6.50 | 3.60 | 3.05 | 3.29 | 4.33 | 3.728 | 8.72 | 4064 | 5157 |
| Quadtree lâche | 21.31 | 5.06 | 4.87 | 4.07 | 10.83 | 3.562 | 16.85 | 4433 | 6266 |
| Kd-tree | 19.87 | 1.97 | 1.81 | 1.90 | 7.24 | 19.768 | 26.87 | 1107 | 1110 |
| BVH dynamique | 76.31 | 10.31 | 11.60 | 33.48 | 65.75 | 15.344 | 87.50 | 5273 | 5276 |
| Sweep and Prune | 16.08 | 15.66 | 7.88 | 19.26 | 43.84 | 1.852 | 45.22 | 586 | 587 |

### Exposants mesurés (pente log-log, uniforme, tailles homogènes, N ≥ 2 000)

| Structure | Construction | Rectangle | kNN | Collisions | Mise à jour |
|---|---:|---:|---:|---:|---:|
| Force brute | - | 0.99 | 0.77 | 1.94 | - |
| Grille uniforme | 1.04 | 0.06 | 0.06 | 1.15 | 0.59 |
| Spatial hash | 1.10 | -0.01 | -0.05 | 1.03 | 0.98 |
| Quadtree lâche | 1.31 | 0.09 | 0.03 | 1.09 | 0.74 |
| Kd-tree | 1.10 | 0.06 | -0.01 | 0.99 | 1.10 |
| BVH dynamique | 1.00 | 0.21 | 0.28 | 1.31 | 0.96 |
| Sweep and Prune | 1.07 | 0.51 | 0.36 | 1.34 | 1.01 |

## Uniforme, tailles variables, N = 50000

Paires en collision : 55833.

| Structure | Construction (ms) | Rectangle (µs) | Cercle (µs) | kNN k=10 (µs) | Collisions (ms) | Mise à jour (ms/image) | Image dyn. (ms) | Mémoire est. (Kio) | Mémoire tas (Kio) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Force brute | 0.00 | 611.27 | 175.39 | 336.26 | 4272.11 | 0.002 | 4171.80 | 0 | 1 |
| Grille uniforme | 3.02 | 1.96 | 1.56 | 2.62 | 7.09 | 1.925 | 8.94 | 2391 | 3517 |
| Spatial hash | 9.51 | 4.08 | 3.30 | 4.09 | 8.73 | 3.488 | 11.87 | 4519 | 5747 |
| Quadtree lâche | 20.20 | 5.44 | 5.45 | 4.42 | 20.33 | 3.563 | 27.34 | 4378 | 6419 |
| Kd-tree | 19.04 | 2.36 | 2.10 | 1.90 | 11.67 | 19.137 | 31.20 | 1107 | 1110 |
| BVH dynamique | 80.91 | 8.21 | 9.37 | 28.77 | 50.10 | 17.387 | 76.07 | 5273 | 5276 |
| Sweep and Prune | 16.63 | 35.79 | 17.58 | 31.99 | 62.98 | 1.801 | 64.40 | 586 | 587 |

### Exposants mesurés (pente log-log, uniforme, tailles variables, N ≥ 2 000)

| Structure | Construction | Rectangle | kNN | Collisions | Mise à jour |
|---|---:|---:|---:|---:|---:|
| Force brute | - | 1.00 | 0.96 | 2.01 | - |
| Grille uniforme | 1.11 | 0.15 | 0.15 | 1.13 | 1.09 |
| Spatial hash | 1.26 | 0.09 | 0.09 | 1.13 | 1.20 |
| Quadtree lâche | 1.42 | 0.18 | 0.14 | 1.09 | 0.84 |
| Kd-tree | 1.15 | 0.13 | 0.06 | 1.04 | 1.11 |
| BVH dynamique | 1.13 | 0.28 | 0.30 | 1.16 | 1.01 |
| Sweep and Prune | 1.15 | 0.57 | 0.49 | 1.48 | 1.17 |

## Amas, tailles homogènes, N = 50000

Paires en collision : 75723.

| Structure | Construction (ms) | Rectangle (µs) | Cercle (µs) | kNN k=10 (µs) | Collisions (ms) | Mise à jour (ms/image) | Image dyn. (ms) | Mémoire est. (Kio) | Mémoire tas (Kio) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Force brute | 0.00 | 619.35 | 176.68 | 325.64 | 4333.38 | 0.002 | 4243.95 | 0 | 0 |
| Grille uniforme | 2.68 | 5.09 | 4.09 | 3.87 | 10.52 | 1.830 | 12.36 | 1928 | 2425 |
| Spatial hash | 4.69 | 8.31 | 6.48 | 5.81 | 12.69 | 2.526 | 14.79 | 3774 | 4543 |
| Quadtree lâche | 20.51 | 8.86 | 7.85 | 4.22 | 21.31 | 6.825 | 34.93 | 4345 | 5809 |
| Kd-tree | 19.27 | 3.68 | 3.45 | 1.96 | 12.09 | 19.402 | 32.78 | 1107 | 1110 |
| BVH dynamique | 86.77 | 15.93 | 30.80 | 51.80 | 56.80 | 15.284 | 69.22 | 5273 | 5276 |
| Sweep and Prune | 16.71 | 18.69 | 10.14 | 13.60 | 53.36 | 1.783 | 52.98 | 586 | 586 |

### Exposants mesurés (pente log-log, amas, tailles homogènes, N ≥ 2 000)

| Structure | Construction | Rectangle | kNN | Collisions | Mise à jour |
|---|---:|---:|---:|---:|---:|
| Force brute | - | 1.00 | 0.95 | 1.99 | - |
| Grille uniforme | 1.11 | 0.15 | 0.06 | 1.09 | 0.86 |
| Spatial hash | 1.11 | 0.12 | 0.07 | 1.11 | 1.11 |
| Quadtree lâche | 1.39 | 0.19 | 0.08 | 1.12 | 1.00 |
| Kd-tree | 1.18 | 0.08 | 0.06 | 1.06 | 1.17 |
| BVH dynamique | 1.16 | 0.31 | 0.55 | 1.18 | 0.98 |
| Sweep and Prune | 1.15 | 0.42 | 0.34 | 1.37 | 1.14 |

## Amas, tailles variables, N = 50000

Paires en collision : 238969.

| Structure | Construction (ms) | Rectangle (µs) | Cercle (µs) | kNN k=10 (µs) | Collisions (ms) | Mise à jour (ms/image) | Image dyn. (ms) | Mémoire est. (Kio) | Mémoire tas (Kio) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Force brute | 0.00 | 676.73 | 190.95 | 389.29 | 4446.37 | 0.002 | 4291.74 | 0 | 1 |
| Grille uniforme | 3.26 | 7.21 | 6.10 | 5.00 | 28.71 | 2.016 | 30.93 | 2107 | 2680 |
| Spatial hash | 9.50 | 13.36 | 7.78 | 6.65 | 28.26 | 2.758 | 30.99 | 4258 | 5160 |
| Quadtree lâche | 20.99 | 10.84 | 9.12 | 4.86 | 41.02 | 5.010 | 52.37 | 4212 | 5969 |
| Kd-tree | 21.22 | 5.40 | 4.92 | 2.02 | 30.67 | 20.375 | 52.72 | 1107 | 1110 |
| BVH dynamique | 80.31 | 22.43 | 24.04 | 38.72 | 144.50 | 17.560 | 142.18 | 5273 | 5276 |
| Sweep and Prune | 16.61 | 38.84 | 21.19 | 27.57 | 79.36 | 1.757 | 81.75 | 586 | 587 |

### Exposants mesurés (pente log-log, amas, tailles variables, N ≥ 2 000)

| Structure | Construction | Rectangle | kNN | Collisions | Mise à jour |
|---|---:|---:|---:|---:|---:|
| Force brute | - | 0.99 | 1.01 | 2.01 | - |
| Grille uniforme | 1.11 | 0.21 | 0.12 | 1.13 | 1.10 |
| Spatial hash | 1.28 | 0.23 | 0.06 | 1.08 | 1.10 |
| Quadtree lâche | 1.38 | 0.20 | 0.08 | 1.08 | 0.96 |
| Kd-tree | 1.19 | 0.17 | 0.08 | 1.08 | 1.17 |
| BVH dynamique | 1.12 | 0.36 | 0.30 | 1.21 | 1.04 |
| Sweep and Prune | 1.13 | 0.50 | 0.44 | 1.38 | 1.19 |

## Statistiques internes (N max, uniforme homogène)

- Grille uniforme : {"cellSize":8.94427190999916,"cols":112,"rows":112}
- Spatial hash : {"cellSize":8.94427190999916,"tableSize":100003}
- Quadtree lâche : {"nodes":19889,"leaves":14917,"maxDepth":8}
- Kd-tree : {"nodes":16383,"depth":13}
- BVH dynamique : {"nodes":99999,"height":19,"reinsertsPerFrame":3950}
- Sweep and Prune : {"swapsPerFrame":287241.5}

## Mobilité (N = 20000) : mise à jour en ms par image

### Uniforme, tailles homogènes

| Structure | 0 % | 10 % | 50 % | 100 % |
|---|---:|---:|---:|---:|
| Grille uniforme | 0.000 | 0.100 | 0.299 | 0.642 |
| Spatial hash | 0.000 | 0.107 | 0.430 | 0.853 |
| Quadtree lâche | 0.001 | 0.123 | 0.469 | 0.795 |
| Kd-tree | 0.000 | 7.508 | 7.449 | 7.196 |
| BVH dynamique | 0.001 | 0.556 | 2.064 | 4.219 |
| Sweep and Prune | 0.001 | 0.256 | 0.511 | 0.630 |

### Amas, tailles variables

| Structure | 0 % | 10 % | 50 % | 100 % |
|---|---:|---:|---:|---:|
| Grille uniforme | 0.001 | 0.121 | 0.374 | 0.683 |
| Spatial hash | 0.001 | 0.186 | 0.653 | 1.042 |
| Quadtree lâche | 0.001 | 0.218 | 0.853 | 1.327 |
| Kd-tree | 0.002 | 7.110 | 7.071 | 7.014 |
| BVH dynamique | 0.001 | 0.651 | 3.187 | 6.139 |
| Sweep and Prune | 0.001 | 0.241 | 0.491 | 0.608 |

## Taille de cellule (N = 20000) : collisions en ms

| Scénario | Structure | 0.5 d | 1 d | 1.5 d | 2 d | 3 d | 4 d | 8 d | 16 d | auto |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Uniforme, tailles homogènes | Grille uniforme | 3.74 | 3.07 | 1.72 | 1.32 | 1.06 | 1.05 | 1.45 | 3.57 | 1.09 |
| Uniforme, tailles homogènes | Spatial hash | 9.39 | 3.89 | 2.79 | 2.03 | 1.61 | 1.48 | 1.73 | 4.52 | 1.48 |
| Uniforme, tailles variables | Grille uniforme | 11.31 | 6.07 | 4.55 | 4.55 | 2.93 | 2.64 | 3.56 | 7.64 | 2.94 |
| Uniforme, tailles variables | Spatial hash | 23.96 | 9.87 | 6.32 | 4.53 | 3.69 | 3.23 | 3.99 | 8.58 | 3.60 |
| Amas, tailles homogènes | Grille uniforme | 11.70 | 6.51 | 5.23 | 4.49 | 4.23 | 4.37 | 5.48 | 9.76 | 5.34 |
| Amas, tailles homogènes | Spatial hash | 15.35 | 8.43 | 5.87 | 5.25 | 4.83 | 5.37 | 7.58 | 13.46 | 7.13 |
| Amas, tailles variables | Grille uniforme | 32.16 | 18.36 | 14.74 | 13.85 | 12.09 | 11.61 | 13.80 | 18.54 | 11.48 |
| Amas, tailles variables | Spatial hash | 47.36 | 23.40 | 16.31 | 13.90 | 13.44 | 12.41 | 15.06 | 24.32 | 12.40 |

Taille automatique retenue : uniform/homogeneous = 8.94, uniform/variable = 8.94, clustered/homogeneous = 8.94, clustered/variable = 8.94.
