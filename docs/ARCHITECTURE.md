# Document d'architecture

Ce document décrit les choix techniques du projet, les structures de données retenues, leurs complexités et l'organisation du code. L'analyse des mesures se trouve dans le [rapport](RAPPORT.md).

## 1. Choix techniques

Le sujet laisse le langage libre. Nous avons retenu **TypeScript exécuté par Node.js**, pour trois raisons.

La première tient au besoin de mesurer. Le moteur V8 compile à la volée les boucles sur tableaux typés (`Float64Array`, `Int32Array`) en code machine, ce qui donne des temps du même ordre de grandeur qu'un langage compilé pour ce type de calcul. Une version Python pure aurait été 50 à 100 fois plus lente et aurait rendu la force brute inutilisable au-delà de quelques milliers d'objets ; numpy aurait vectorisé la force brute mais pas les parcours d'arbre, ce qui fausse la comparaison.

La deuxième est la visualisation : le même code d'algorithmes tourne dans le navigateur, sans portage, grâce à Vite. La troisième est le typage statique, qui sécurise un code où tout passe par des indices entiers.

Le prix à payer est le bruit de mesure (compilation à la volée, ramasse-miettes) et l'impossibilité de connaître la taille exacte d'un objet en mémoire. Le banc de mesure compense par des échauffements, des médianes et une double mesure de la mémoire (section 7).

| Outil | Rôle | Justification |
|---|---|---|
| Node.js ≥ 22.18 | Exécution des benchmarks | Retrait natif des types TypeScript, sans transpileur |
| TypeScript 5.9 (`tsc --noEmit`) | Vérification des types | Mode strict, `erasableSyntaxOnly` pour rester compatible avec le retrait natif |
| Vitest | Tests unitaires et de conformité | Rapide, compatible TypeScript sans configuration |
| Vite | Visualisation web | Sert `viz/` et importe directement `src/` |

Le code d'algorithmes n'a **aucune dépendance** d'exécution.

Un détail a pesé sur la mesure. Au départ, les benchmarks passaient par `tsx`, qui s'appuie sur esbuild. Le profilage a montré que 32 % du temps de construction du BVH partait dans une fonction `__name` qu'esbuild injecte autour de chaque fermeture (pour conserver son nom). Nous avons donc basculé sur le retrait de types natif de Node (le code exécuté est alors exactement le code écrit) et sorti les fermetures des boucles chaudes. L'insertion dans le BVH est passée d'environ 9 µs à 1,3 µs.

## 2. Modèle de données

### 2.1 Le monde

Le monde ([src/core/World.ts](../src/core/World.ts)) est un rectangle `[0, largeur] x [0, hauteur]` peuplé de **disques**. Les attributs sont rangés en structure de tableaux (un `Float64Array` par attribut : `x`, `y`, `r`, `vx`, `vy`) plutôt qu'en tableau d'objets. Ce choix a deux effets : les parcours lisent une mémoire contiguë, et un objet n'est plus qu'un entier (son indice), ce qui permet aux structures de stocker des `Int32Array` au lieu de références.

Le disque est la forme la plus courante pour les entités d'un jeu 2D (unités, projectiles, particules). Chaque structure travaille sur la boîte englobante `[x - r, x + r] x [y - r, y + r]` et termine par un test exact disque/zone.

La simulation (`World.step`) déplace les objets mobiles en ligne droite et les fait rebondir sur les bords. Elle remplit la liste `moved` des objets déplacés, que les structures incrémentales exploitent.

### 2.2 Générateur de scènes

[src/core/scenario.ts](../src/core/scenario.ts) produit des scènes reproductibles (générateur pseudo-aléatoire à graine, [src/core/random.ts](../src/core/random.ts)) selon les quatre axes du sujet.

| Axe | Valeurs | Détail |
|---|---|---|
| Nombre d'objets | 500 à 50 000 | Densité constante de 0,05 objet par unité², le côté du monde vaut √(N / 0,05) |
| Répartition | uniforme, en amas | Amas gaussiens d'environ 200 objets, densité locale 8 fois la moyenne, déplacement commun (troupe) |
| Taille | homogène, très variable | Homogène : r = 1. Variable : 95 % entre 0,5 et 1,5 ; 5 % entre 4 et 16 (rapport 32 entre extrêmes) |
| Dynamique | proportion d'objets mobiles | 0 % (statique) à 100 %, vitesse ≤ 0,5 unité par pas |

Garder la densité constante quand N augmente est un choix délibéré. Dans un monde de taille fixe, doubler N quadruple le nombre de paires en contact, et toutes les méthodes finissent en O(n²) simplement parce que la sortie est quadratique. À densité constante, le nombre de paires reste proportionnel à N et les pentes mesurées reflètent le coût de la structure.

### 2.3 Sémantique des opérations

L'interface [src/core/SpatialIndex.ts](../src/core/SpatialIndex.ts) est commune aux sept structures.

| Opération | Contrat |
|---|---|
| `build(world)` | Construction complète |
| `update()` | Synchronisation après un pas de simulation (objets listés dans `world.moved`) |
| `queryRect(minX, minY, maxX, maxY)` | Objets dont le disque intersecte le rectangle |
| `queryCircle(cx, cy, rayon)` | Objets dont le disque intersecte le cercle |
| `nearest(px, py, k)` | k objets dont le **centre** est le plus proche, triés ; égalités départagées par identifiant |
| `collisions()` | Toutes les paires de disques qui se touchent ou se recouvrent, chacune une fois, sous la forme (min, max) |
| `memoryBytes()` | Estimation de la mémoire propre à la structure |
| `debugDraw(sink)` | Primitives de dessin pour la visualisation |

Le départage des égalités au kNN par identifiant ([src/core/heaps.ts](../src/core/heaps.ts), `KnnHeap`) n'est pas décoratif : il rend le résultat déterministe, ce qui permet aux tests d'exiger une égalité stricte avec la force brute.

## 3. Structures implémentées

Le sujet impose trois familles (force brute, grille ou hachage, arbre). Nous en avons implémenté sept, dont deux bonus (Sweep and Prune, BVH dynamique), pour couvrir les deux grandes approches : partitionner l'**espace** (grille, hash, quadtree, kd-tree) ou partitionner les **objets** (BVH, Sweep and Prune).

### 3.1 Force brute

[src/structures/BruteForce.ts](../src/structures/BruteForce.ts). Aucune structure : chaque requête parcourt tous les objets. Elle sert de référence de correction pour les tests et de point de comparaison pour les mesures.

### 3.2 Grille uniforme

[src/structures/UniformGrid.ts](../src/structures/UniformGrid.ts). Tableau dense de cellules carrées. Un objet est inscrit dans **toutes** les cellules que recouvre sa boîte, ce qui garde des requêtes simples (on ne regarde que les cellules de la zone) au prix d'un coût proportionnel à la taille des objets.

Deux décisions méritent d'être signalées. Pour les collisions, une même paire peut apparaître dans plusieurs cellules communes. Plutôt qu'une table de doublons, nous ne retenons la paire que dans la cellule qui contient le coin inférieur de l'intersection des deux boîtes : cette cellule appartient forcément aux deux objets, et elle est unique. Pour le kNN, la recherche progresse par anneaux de cellules et s'arrête dès que la distance du point au bord du bloc déjà visité dépasse le k-ième candidat.

La taille de cellule par défaut vaut `2 × max(diamètre moyen, espacement moyen)`, soit environ quatre objets par cellule. Cette règle vient d'un balayage expérimental ([bench/cellSize.ts](../bench/cellSize.ts)) commenté dans le rapport.

### 3.3 Spatial hashing

[src/structures/SpatialHash.ts](../src/structures/SpatialHash.ts). Même découpage en cellules, mais la cellule (i, j) est rangée dans une table de hachage de taille fixe avec la fonction de Teschner et al. (2003) : `(i·73856093 xor j·19349663) mod T`, T premier. Le monde n'a plus besoin d'être borné et la mémoire ne dépend plus de sa surface. Deux cellules pouvant tomber dans le même seau, chaque entrée stocke le triplet (objet, i, j) et les tests ignorent les entrées d'une autre cellule.

### 3.4 Quadtree lâche

[src/structures/LooseQuadtree.ts](../src/structures/LooseQuadtree.ts). Le quadtree de Finkel et Bentley (1974) range des points. Avec des objets étendus, un petit objet posé sur une frontière ne tient dans aucun enfant et remonte vers la racine, ce qui dégrade tout l'arbre. Nous avons choisi la variante **lâche** : la zone d'accueil d'un nœud est deux fois plus grande que sa cellule, et un objet descend dans un enfant dès que son rayon est inférieur au demi-côté de la cellule enfant. La place d'un objet se décide alors par son centre et sa taille, en O(profondeur).

Une feuille se découpe au-delà de 8 objets ; un sous-arbre est refusionné sous 4 objets. Cet écart évite qu'un objet oscillant autour du seuil provoque un découpage puis une fusion à chaque image.

La mise à jour est incrémentale : un objet qui reste dans la cellule de son nœud ne coûte rien. Pour les collisions, les zones lâches de deux frères se chevauchent, donc des objets de branches différentes peuvent se toucher ; la détection est une jointure de sous-arbres en quatre familles de paires disjointes, élaguée sur la boîte réelle de chaque sous-arbre recalculée en une passe. Notre première version ne testait que les couples ancêtre/descendant et oubliait ces paires entre frères : c'est le test de conformité qui l'a révélé.

### 3.5 Kd-tree

[src/structures/KdTree.ts](../src/structures/KdTree.ts). Kd-tree de Bentley (1975) sur les centres, coupé à la médiane (sélection rapide en O(n) par niveau), selon l'axe de plus grand étalement plutôt qu'en alternant x et y, ce qui résiste mieux aux amas. Les feuilles regroupent jusqu'à 8 objets. Les nœuds sont stockés à plat dans des tableaux typés.

Chaque nœud garde aussi la boîte des disques de son sous-arbre. Les requêtes de zone et les collisions élaguent sur cette boîte, le kNN sur les plans de coupe, comme dans l'article. Les collisions passent par une auto-jointure de l'arbre (on descend simultanément dans deux sous-arbres dont les boîtes se chevauchent).

Le kd-tree est statique : Bentley note déjà que les suppressions y sont coûteuses et déséquilibrent l'arbre. La mise à jour est donc une reconstruction complète, sautée si rien n'a bougé.

### 3.6 BVH dynamique (bonus)

[src/structures/DynamicBVH.ts](../src/structures/DynamicBVH.ts). Arbre binaire de boîtes englobantes sur le modèle du `b2DynamicTree` de Box2D. Chaque feuille porte un objet et une boîte élargie (marge de 0,5 rayon moyen, étirée de deux pas de vitesse). Tant que l'objet reste dans sa boîte élargie, la mise à jour ne coûte rien ; sinon, la feuille est retirée puis réinsérée. L'insertion choisit à chaque niveau le côté qui augmente le moins le périmètre total (en 2D, le périmètre tient le rôle de l'aire dans l'heuristique de surface), puis des rotations de type AVL rééquilibrent l'arbre.

### 3.7 Sweep and Prune (bonus)

[src/structures/SweepAndPrune.ts](../src/structures/SweepAndPrune.ts). Les objets sont triés par bord gauche ; pour les collisions, on balaie la liste et on ne compare un objet qu'aux suivants dont le bord gauche précède son bord droit. Comme dans I-COLLIDE (Cohen et al., 1995), la cohérence temporelle est exploitée par un tri par insertion qui remet en ordre une liste presque triée en O(n + échanges). Les requêtes de zone et le kNN utilisent une recherche dichotomique dans la liste triée, ce qui n'élague que selon x.

## 4. Complexités théoriques

Notations : n objets, k voisins demandés, m résultats, s nombre moyen de cellules occupées par un objet, d profondeur de l'arbre, B taille des feuilles.

| Structure | Construction | Mise à jour (par image) | Requête de zone | kNN | Collisions | Mémoire |
|---|---|---|---|---|---|---|
| Force brute | O(1) | O(1) | O(n) | O(n log k) | O(n²) | O(1) |
| Grille uniforme | O(cellules + n·s) | O(n·s) au pire, O(1) par objet resté dans ses cellules | O(cellules de la zone + m) | O(k) cellules en uniforme | O(n·s·ρ), ρ objets par cellule | O(cellules + n·s) |
| Spatial hash | O(T + n·s) | idem grille | idem grille + collisions de hachage | idem grille | idem grille | O(T + n·s), indépendante de la surface |
| Quadtree lâche | O(n·d) | O(1) si l'objet reste dans sa cellule, O(d) sinon | O(d + nœuds visités + m) | O((d + k) log n) | O(n·d) en pratique | O(n) |
| Kd-tree | O(n log n) | O(n log n) (reconstruction) | O(√n + m) au pire (points 2D) | O(log n) en moyenne | O(n log n + m) en pratique | O(n) |
| BVH dynamique | O(n log n) | O(1) si l'objet reste dans sa boîte élargie, O(log n) sinon | O(log n + m) en pratique, O(n) au pire | O(k log n) en pratique | O(n log n + m) en pratique | O(n) |
| Sweep and Prune | O(n log n) | O(n + échanges) | O(log n + bande en x) ≈ O(√n) en uniforme | O(log n + bande en x) | O(n + paires recouvrantes en x) | O(n) |

Ces complexités supposent une répartition « raisonnable ». Les pires cas sont connus : tous les objets dans une cellule pour la grille (O(n²)), tous les objets sur une même colonne verticale pour Sweep and Prune, un arbre dégénéré pour le BVH sans rééquilibrage. Le rapport confronte ces ordres de grandeur aux pentes mesurées.

## 5. Organisation du code

```
src/
  core/
    World.ts          monde 2D en structure de tableaux, simulation
    scenario.ts       générateur de scènes (N, répartition, taille, mobilité)
    SpatialIndex.ts   interface commune et sémantique des opérations
    geometry.ts       tests géométriques élémentaires
    heaps.ts          tas des k meilleurs, file de priorité, marqueur de visite
    memory.ts         constantes de l'estimation mémoire
    random.ts         générateur pseudo-aléatoire à graine
  structures/
    BruteForce.ts  UniformGrid.ts  SpatialHash.ts  LooseQuadtree.ts
    KdTree.ts      DynamicBVH.ts   SweepAndPrune.ts
    index.ts          registre des structures
tests/
  core.test.ts        géométrie, files de priorité, générateur
  structures.test.ts  conformité à la force brute, cas limites, invariants
  helpers.ts          comparaison structure / référence
bench/
  run.ts              campagne de mesures principale et expérience de mobilité
  cellSize.ts         balayage de la taille de cellule
  measure.ts          chronométrage (médiane) et mesure mémoire
  charts.ts           figures SVG et résumé chiffré
  snapshots.ts        capture statique des structures
viz/
  index.html, main.ts visualisation interactive (Vite + canvas)
results/              mesures brutes (JSON, CSV) et résumé
docs/                 analyse du sujet, architecture, rapport, figures
```

Les boucles chaudes sont écrites en ligne (ternaires imbriquées, pas de fonctions utilitaires ni de fermetures). Les analyseurs de style signalent une complexité cognitive élevée sur ces fonctions ; c'est assumé, la lisibilité étant reportée sur les commentaires.

## 6. Stratégie de test

Le cœur de la validation est un **test différentiel** ([tests/structures.test.ts](../tests/structures.test.ts)) : chaque structure est comparée à la force brute sur les quatre scénarios, pour les quatre opérations, avec des requêtes aléatoires dont certaines débordent du monde. La comparaison est faite en statique, puis après 24 pas de simulation à vitesse élevée (pour forcer les changements de cellule et les réinsertions), puis sur une scène où seuls 20 % des objets bougent.

S'y ajoutent des cas limites (monde vide, objet unique, k supérieur à n, quarante objets superposés au même point, objets sur les bords, un objet géant qui recouvre tout le monde, table de hachage minuscule) et des invariants internes : effectifs et rattachements du quadtree, emboîtement des boîtes et hauteurs du BVH, tri de la liste du Sweep and Prune.

Le banc de mesure ajoute un contrôle croisé : pour chaque scène, toutes les structures doivent trouver le même nombre de paires, sinon le programme le signale et sort en erreur.

Une intégration continue ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) rejoue à chaque push la vérification des types, les tests, la construction de la visualisation et un mini-banc de mesure soumis à ce contrôle croisé.

## 7. Banc de mesure

Le protocole complet est décrit dans le rapport. En résumé, chaque temps est la médiane de plusieurs répétitions après une exécution d'échauffement ; les requêtes sont chronométrées par lots de 256 ; la phase dynamique rejoue la même trajectoire pour toutes les structures.

La mémoire est mesurée de deux façons. L'estimation analytique (`memoryBytes`) compte les tableaux typés à leur taille exacte et les tableaux et objets JavaScript avec des tailles d'en-tête documentées dans [src/core/memory.ts](../src/core/memory.ts). La mesure empirique est la variation de `heapUsed + arrayBuffers` autour d'une construction, entre deux passages forcés du ramasse-miettes (`--expose-gc`). La première est stable mais repose sur des hypothèses ; la seconde est réelle mais bruitée. Le rapport compare les deux.
