# Partitionnement spatial pour le jeu vidéo : comparaison expérimentale de sept structures

| | |
|---|---|
| Auteur(s) | [À COMPLÉTER : nom et prénom de chaque membre du groupe] |
| Formation | M2 Architecture et Développement Logiciel, [À COMPLÉTER : promotion et groupe] |
| Module | Algorithmie comparative |
| Enseignant | [À COMPLÉTER : nom de l'enseignant] |
| Date de rendu | [À COMPLÉTER : date de rendu] |

## 1. Introduction

Une image de jeu à 60 images par seconde laisse 16,7 ms pour tout faire : logique, physique, IA, rendu. Or la question « qui touche qui ? » posée naïvement à 50 000 objets revient à examiner 1 249 975 000 paires. Sur notre machine de test, cela prend environ 4,4 secondes, soit plus de 250 images de retard. Le problème n'est pas propre à la collision : l'IA qui cherche les ennemis à portée, le moteur de rendu qui écarte les objets hors champ ou une simulation de particules qui calcule des interactions locales posent la même question de voisinage.

Les structures de partitionnement spatial répondent à cette question en évitant de comparer ce qui est loin. Il en existe beaucoup, et la littérature du jeu vidéo les présente souvent comme interchangeables. Ce n'est pas notre expérience. Leur intérêt dépend de la scène : nombre d'objets, répartition, écarts de taille, proportion d'objets qui bougent.

La question que nous traitons est donc la suivante : **pour un type de scène donné, quelle structure choisir, et pourquoi ?** Nous avons implémenté sept structures derrière une interface commune, vérifié qu'elles donnent exactement les mêmes réponses qu'une recherche exhaustive, puis mesuré leur comportement en faisant varier les quatre paramètres du sujet. La partie 2 présente les structures et leurs complexités théoriques, la partie 3 le protocole, la partie 4 les mesures, la partie 5 les confronte à la théorie, et la partie 6 en tire des recommandations par type de jeu.

## 2. Les structures étudiées

Le détail des implémentations figure dans le [document d'architecture](ARCHITECTURE.md). On en retient ici l'idée directrice et ce qui distingue chaque structure.

Deux familles s'opposent. La première **partitionne l'espace** : on découpe le plan en régions et on range chaque objet dans la ou les régions qu'il occupe. C'est le cas de la grille uniforme, du spatial hashing, du quadtree et du kd-tree. La seconde **partitionne les objets** : on regroupe des objets proches et on décrit chaque groupe par une boîte englobante ou un intervalle. C'est le cas du BVH et du Sweep and Prune.

La **force brute** sert de référence : elle teste tout, n'a rien à construire ni à mettre à jour.

La **grille uniforme** découpe le monde en cellules carrées de taille fixe. Un objet est inscrit dans toutes les cellules que recouvre sa boîte. Une requête ne visite que les cellules de la zone ; une paire en collision ne peut exister qu'entre objets d'une même cellule. Sa force est la simplicité (pas de hiérarchie, accès direct par division), sa faiblesse est le réglage : la taille de cellule convient à une taille d'objet et à une densité, pas à toutes.

Le **spatial hashing** de Teschner et al. (2003) garde le découpage en cellules mais range chaque cellule dans une table de hachage de taille fixe. Le monde n'a plus besoin d'être borné et la mémoire ne dépend plus de sa surface. En contrepartie, chaque accès passe par un calcul de hachage et des cellules différentes peuvent partager un seau.

Le **quadtree** de Finkel et Bentley (1974) subdivise récursivement le plan en quatre là où les objets sont nombreux : il s'adapte à la densité. Nous avons implémenté la variante « lâche » (loose quadtree), où la zone d'accueil d'un nœud est deux fois plus grande que sa cellule. Sans cela, un petit objet posé sur une frontière remonte vers la racine et dégrade l'arbre ; avec, la place d'un objet ne dépend que de son centre et de sa taille.

Le **kd-tree** de Bentley (1975) coupe récursivement l'ensemble des objets en deux moitiés égales, alternativement selon x et y (nous coupons selon l'axe le plus étalé). Il est parfaitement équilibré par construction, mais statique : le maintenir sous insertions et suppressions est coûteux, si bien qu'on le reconstruit à chaque image.

Le **BVH dynamique** (bonus), sur le modèle de celui de Box2D, est un arbre binaire de boîtes englobantes. Chaque objet reçoit une boîte élargie d'une marge ; tant qu'il y reste, la mise à jour ne coûte rien.

Le **Sweep and Prune** (bonus), introduit par I-COLLIDE (Cohen et al., 1995), trie les objets selon leur bord gauche et balaie cette liste. D'une image à l'autre, la liste reste presque triée et un tri par insertion la répare en temps quasi linéaire : c'est l'exploitation de la cohérence temporelle.

Le tableau suivant donne les complexités attendues (n objets, k voisins, m résultats, s cellules occupées par objet, d profondeur).

| Structure | Construction | Mise à jour par image | Requête de zone | kNN | Toutes les collisions |
|---|---|---|---|---|---|
| Force brute | O(1) | O(1) | O(n) | O(n log k) | O(n²) |
| Grille uniforme | O(n·s) | O(n·s), O(1) par objet immobile en cellule | O(cellules + m) | O(k) cellules | O(n) si la cellule est bien réglée |
| Spatial hash | O(n·s) | idem grille | idem grille | idem grille | O(n) |
| Quadtree lâche | O(n·d) | O(1) à O(d) par objet déplacé | O(d + m) | O((d + k) log n) | O(n·d) |
| Kd-tree | O(n log n) | O(n log n), reconstruction | O(√n + m) au pire | O(log n) en moyenne | O(n log n) |
| BVH dynamique | O(n log n) | O(1) à O(log n) par objet déplacé | O(log n + m) | O(k log n) | O(n log n) |
| Sweep and Prune | O(n log n) | O(n + échanges) | O(log n + bande en x) | O(log n + bande en x) | O(n + recouvrements en x) |

Ces bornes cachent des constantes très différentes, et c'est précisément ce que les mesures doivent révéler.

## 3. Protocole expérimental

### 3.1 Scènes

Toutes les scènes sont générées de façon reproductible (graine fixe). Les objets sont des disques. Nous faisons varier les quatre paramètres demandés.

| Paramètre | Valeurs testées |
|---|---|
| Nombre d'objets | 500, 1 000, 2 000, 5 000, 10 000, 20 000, 50 000 |
| Répartition | uniforme ; en amas gaussiens d'environ 200 objets, huit fois plus denses que la moyenne |
| Taille | homogène (rayon 1) ; très variable (95 % de rayons entre 0,5 et 1,5, 5 % entre 4 et 16) |
| Dynamique | statique ; 100 % mobiles ; et une expérience dédiée à 0, 10, 50 et 100 % d'objets mobiles |

Nous avons fait le choix de garder la **densité constante** (0,05 objet par unité²) : le monde grandit avec N. Dans un monde de taille fixe, doubler N quadruple le nombre de paires en contact, et toutes les méthodes deviennent quadratiques pour une raison qui ne tient pas à la structure. À densité constante, le nombre de paires reste proportionnel à N, ce qui rend les pentes mesurées interprétables. C'est aussi plus proche d'un jeu, où un niveau plus grand accueille plus d'entités.

### 3.2 Mesures

Pour chaque scène et chaque structure, le banc ([bench/run.ts](../bench/run.ts)) relève les quatre grandeurs du sujet. Le temps de construction est la médiane de plusieurs constructions complètes. Le temps de requête est une moyenne sur des lots de 256 requêtes rectangle (20 x 20), cercle (rayon 10) et kNN (k = 10) ; elles sont centrées sur des objets tirés au hasard, ce qui correspond au cas d'une unité qui cherche ses voisins. Vient ensuite le temps de détection de toutes les paires en collision sur la scène figée. La phase dynamique rejoue la même trajectoire pour toutes les structures : après deux images d'échauffement, on chronomètre sur vingt images la mise à jour puis la détection, et on garde les médianes.

La mémoire est mesurée de deux façons, parce qu'aucune n'est satisfaisante seule. L'estimation analytique compte ce que contient la structure (tableaux typés à leur taille exacte, tableaux et objets JavaScript avec des tailles d'en-tête documentées). La mesure empirique est la variation de la mémoire du processus autour d'une construction, entre deux passages forcés du ramasse-miettes.

JavaScript complique la mesure : le code est d'abord interprété puis compilé à la volée, et le ramasse-miettes peut se déclencher n'importe quand. Nous avons donc fait tourner chaque structure sur plusieurs scènes avant la première mesure (échauffement), répété chaque mesure jusqu'à un budget de 250 ms (au moins 3 fois, au plus 100) et retenu la médiane.

Avant de mesurer quoi que ce soit, il fallait s'assurer que les structures calculent la même chose. Les tests ([tests/structures.test.ts](../tests/structures.test.ts)) comparent chacune à la force brute sur les quatre opérations, en statique et après des dizaines de pas de simulation, plus une série de cas limites. Le banc lui-même vérifie que toutes les structures trouvent le même nombre de paires sur chaque scène. Cette vérification a servi : la première version du quadtree oubliait les collisions entre objets de deux nœuds frères, ce qu'aucune mesure de temps n'aurait révélé.

### 3.3 Environnement

Les mesures ont été faites sur un ordinateur portable : processeur Intel Core i5-1035G1 (4 cœurs, 8 fils, 1,0 GHz nominal), 12 Gio de mémoire, Windows 11, Node.js 22.19. Le programme est mono-fil. La campagne complète a duré 922 secondes, échauffement compris. Les données brutes sont dans [results/benchmark.json](../results/benchmark.json) (et `.csv`), les tableaux complets dans [results/summary.md](../results/summary.md). Un portable n'est pas une machine de mesure idéale (gestion d'énergie, fréquence variable) ; nous discutons ce point dans les limites.

## 4. Résultats

Les figures sont en échelle log-log : une droite de pente 1 signale une croissance linéaire, une pente 2 une croissance quadratique, une droite horizontale un coût indépendant de N. Chaque figure contient quatre panneaux, un par scénario.

### 4.1 La force brute, ou pourquoi on partitionne

La force brute se comporte exactement comme prévu. La détection des collisions croît avec une pente mesurée entre 1,94 et 2,01 selon le scénario : 0,5 ms à 500 objets, 8,8 ms à 2 000, 4,6 s à 50 000. Le budget d'une image (16,7 ms) est franchi entre 2 000 et 5 000 objets. Ses requêtes coûtent O(n) (pente ≈ 1) : 650 µs pour un rectangle à 50 000 objets, quand la grille répond en 1,6 µs.

La suite du rapport compare donc surtout les six autres structures entre elles. On notera toutefois qu'à 500 objets, la force brute reste sous la demi-milliseconde par image : pour un jeu de quelques centaines d'entités, aucune structure n'est nécessaire.

### 4.2 Construction

![Temps de construction](figures/build.svg)

| N = 50 000 | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|
| Construction (ms), uniforme homogène | 3,0 | 6,5 | 21,3 | 19,9 | 76,3 | 16,1 |
| Construction (ms), amas variables | 3,3 | 9,5 | 21,0 | 21,2 | 80,3 | 16,6 |

La grille se construit le plus vite, et de loin : une division par objet et un ajout dans un tableau. Le spatial hash fait le même travail mais paie le calcul de hachage, le modulo et des seaux plus encombrés, d'où un facteur deux. Kd-tree et Sweep and Prune sont dominés par leur tri ou leur sélection en O(n log n), et se tiennent autour de 16 à 21 ms.

Le BVH est le plus lent (76 à 87 ms). Il est construit par 50 000 insertions successives, chacune descendant l'arbre, créant un nœud et remontant pour rééquilibrer. C'est le prix d'une structure pensée pour l'insertion incrémentale ; une construction descendante par tri, comme celle du kd-tree, serait bien plus rapide, mais ce n'est pas l'usage visé.

Le quadtree a une particularité : sa pente de construction (1,31 à 1,42) dépasse celle d'un O(n log n). Le coût par objet passe de 211 ns à 20 000 objets à 426 ns à 50 000. Chaque nœud est un objet JavaScript avec son propre tableau d'objets, soit environ 20 000 allocations pour 50 000 objets : nous attribuons cette dérive au ramasse-miettes et à la dispersion des nœuds en mémoire, les structures à tableaux typés (kd-tree, BVH, SAP) ne la montrant pas.

### 4.3 Requêtes de zone et plus proches voisins

![Requête rectangle](figures/query-rect.svg)

![k plus proches voisins](figures/query-knn.svg)

La figure des requêtes cercle ([figures/query-circle.svg](figures/query-circle.svg)) est très proche de celle des rectangles et n'est pas reproduite.

| N = 50 000 | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|
| Rectangle (µs), uniforme homogène | 1,64 | 3,60 | 5,06 | 1,97 | 10,31 | 15,66 |
| Rectangle (µs), amas variables | 7,21 | 13,36 | 10,84 | 5,40 | 22,43 | 38,84 |
| kNN k = 10 (µs), uniforme homogène | 2,28 | 3,29 | 4,07 | 1,90 | 33,48 | 19,26 |
| kNN k = 10 (µs), amas variables | 5,00 | 6,65 | 4,86 | 2,02 | 38,72 | 27,57 |

Pour une requête de taille fixe, grille, hash, quadtree et kd-tree ont un coût presque indépendant de N : les pentes mesurées vont de -0,05 à 0,23. C'est le résultat attendu (O(1) cellules visitées pour la grille, O(log n) nœuds pour les arbres, et log n varie peu entre 2 000 et 50 000).

Deux structures se détachent. La **grille** est la plus rapide en répartition uniforme : elle visite directement les quelques cellules de la zone. Le **kd-tree** est le meilleur dès que la répartition devient irrégulière, et surtout pour le kNN, où il reste à 2 µs dans tous les scénarios. Son équilibre parfait et ses plans de coupe font que la descente vers les voisins tombe juste du premier coup. La grille, elle, perd en amas : sa taille de cellule est réglée sur la densité moyenne, alors qu'un amas est huit fois plus dense, et chaque cellule y contient huit fois plus d'objets à examiner. Le quadtree, qui s'adapte à la densité, garde un kNN stable (4,1 à 4,9 µs) et passe de justesse devant la grille dans les amas à tailles variables.

Le **Sweep and Prune** est le seul dont le coût de requête grandit nettement avec N (pente 0,42 à 0,57). L'explication est géométrique, nous y revenons en partie 5 : il ne trie que selon x et doit parcourir toute une bande verticale du monde. Les tailles variables l'affectent plus que les autres (rectangle de 15,7 à 35,8 µs en uniforme) parce que la bande doit être élargie du diamètre du plus gros objet.

Le **BVH** est décevant au kNN (29 à 52 µs). Chaque feuille ne porte qu'un objet, les boîtes élargies se recouvrent, et la borne inférieure de distance (point-boîte) est lâche : il faut ouvrir beaucoup de nœuds avant de pouvoir conclure.

### 4.4 Détection de toutes les collisions

![Détection des collisions](figures/collisions.svg)

| N = 50 000 | Paires | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|---:|
| Uniforme homogène (ms) | 15 752 | 3,07 | 4,33 | 10,83 | 7,24 | 65,75 | 43,84 |
| Uniforme variable (ms) | 55 833 | 7,09 | 8,73 | 20,33 | 11,67 | 50,10 | 62,98 |
| Amas homogènes (ms) | 75 723 | 10,52 | 12,69 | 21,31 | 12,09 | 56,80 | 53,36 |
| Amas variables (ms) | 238 969 | 28,71 | 28,26 | 41,02 | 30,67 | 144,50 | 79,36 |

La grille gagne dans les quatre scénarios, à égalité avec le hash dans le plus difficile. Le kd-tree suit de près, et le rejoint presque dès que la scène se densifie. Il faut lire ce tableau avec le nombre de paires en tête : le scénario « amas, tailles variables » produit 239 000 paires, quinze fois plus que l'uniforme homogène. Rapporté à la paire, le coût de la grille baisse même dans les scènes denses (0,19 µs par paire en uniforme homogène, 0,12 en amas variables) : la structure ne se dégrade pas, c'est la quantité de travail utile qui augmente.

Le résultat qui nous a le plus surpris concerne les tailles variables. On s'attendait à voir la grille s'effondrer, puisqu'un objet de rayon 16 occupe une vingtaine de cellules de 8,9 unités. Ce n'est pas le cas : ces grands objets ne sont que 5 % de la population, et le surcoût de leurs inscriptions multiples reste modeste. Ce point mérite d'être nuancé : avec une proportion plus forte de grands objets, ou une cellule réglée sur les petits, la conclusion pourrait s'inverser.

Le BVH et le Sweep and Prune sont de trois à vingt fois plus lents que la grille selon le scénario. Pour le Sweep and Prune, la cause est la même que pour ses requêtes (partie 5). Pour le BVH, la jointure de l'arbre avec lui-même descend jusqu'aux feuilles d'un seul objet et compare des boîtes élargies qui se chevauchent : il examine beaucoup plus de couples de nœuds que le kd-tree, dont les feuilles regroupent huit objets.

### 4.5 Mise à jour et scènes dynamiques

![Coût de mise à jour](figures/update.svg)

![Coût d'une image dynamique](figures/frame.svg)

| N = 50 000, 100 % mobiles | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|
| Mise à jour (ms/image), uniforme homogène | 1,69 | 3,73 | 3,56 | 19,77 | 15,34 | 1,85 |
| Image complète (ms), uniforme homogène | 4,53 | 8,72 | 16,85 | 26,87 | 87,50 | 45,22 |
| Mise à jour (ms/image), amas variables | 2,02 | 2,76 | 5,01 | 20,38 | 17,56 | 1,76 |
| Image complète (ms), amas variables | 30,93 | 30,99 | 52,37 | 52,72 | 142,18 | 81,75 |

C'est ici que les structures se séparent le plus. La grille et le Sweep and Prune mettent à jour 50 000 objets mobiles en moins de 2 ms. La grille ne touche qu'aux objets qui changent de cellule ; le Sweep and Prune répare sa liste presque triée par insertion. Le quadtree et le hash suivent (2,8 à 5 ms).

Le kd-tree, reconstruit à chaque image, coûte 20 ms : il dépasse à lui seul le budget d'une image à 60 i/s, alors que ses requêtes sont parmi les meilleures. Le BVH coûte 15 à 18 ms. Sa boîte élargie évite pourtant la plupart des réinsertions, mais 8 % des objets en sortent à chaque image (3 950 réinsertions sur 50 000 en uniforme), et chaque réinsertion est une suppression puis une insertion avec rééquilibrage.

Sur l'image complète (mise à jour puis collisions), deux structures tiennent dans le budget de 16,7 ms à 50 000 objets mobiles en répartition uniforme : la grille (4,5 ms) et le hash (8,7 ms). Le quadtree est à la limite (16,8 ms). Dans le scénario le plus dense, aucune structure n'y parvient à 50 000 objets, mais grille et hash y arrivent encore à 20 000 (13,0 et 14,4 ms).

![Mise à jour selon la part d'objets mobiles](figures/mobility.svg)

L'expérience de mobilité (N = 20 000) isole le coût de mise à jour. Quand rien ne bouge, toutes les structures ne coûtent rien (le kd-tree et le Sweep and Prune sautent leur travail si aucun objet n'a bougé). Dès que 10 % des objets bougent, le kd-tree doit tout reconstruire et paie 7,1 à 7,5 ms, comme à 100 %. Les structures incrémentales, elles, paient en proportion des objets déplacés : la grille passe de 0,10 ms (10 %) à 0,64 ms (100 %), le BVH de 0,56 à 4,2 ms. Le Sweep and Prune a un plancher (0,24 à 0,26 ms dès 10 %) puisqu'il reparcourt toute la liste, mais il reste très bon à 100 %.

| N = 20 000, uniforme homogène | 0 % | 10 % | 50 % | 100 % |
|---|---:|---:|---:|---:|
| Grille | 0,000 | 0,100 | 0,299 | 0,642 |
| Quadtree | 0,001 | 0,123 | 0,469 | 0,795 |
| Kd-tree | 0,000 | 7,508 | 7,449 | 7,196 |
| BVH | 0,001 | 0,556 | 2,064 | 4,219 |
| Sweep and Prune | 0,001 | 0,256 | 0,511 | 0,630 |

### 4.6 Occupation mémoire

![Mémoire par objet](figures/memory.svg)

| N = 50 000, uniforme homogène | Grille | Hash | Quadtree | Kd-tree | BVH | SAP |
|---|---:|---:|---:|---:|---:|---:|
| Estimation (Kio) | 2 244 | 4 064 | 4 433 | 1 107 | 5 273 | 586 |
| Mesure du tas (Kio) | 3 495 | 5 157 | 6 266 | 1 110 | 5 276 | 587 |
| Mesure par objet (octets) | 72 | 106 | 128 | 23 | 108 | 12 |

La mémoire par objet est constante pour toutes les structures (figure ci-dessus) : elles sont toutes en O(n) à densité constante. Le Sweep and Prune est le plus sobre (un indice et une clé par objet), suivi du kd-tree (23 octets). Le BVH réserve deux nœuds par objet de 52 octets chacun. Grille, hash et quadtree occupent 70 à 130 octets par objet, surtout à cause des tableaux JavaScript qui portent les listes de cellules et de nœuds.

La comparaison des deux méthodes de mesure est instructive. Pour les structures bâties sur des tableaux typés (kd-tree, BVH, SAP), estimation et mesure coïncident à 0,3 % près. Pour celles qui utilisent des tableaux JavaScript, la mesure dépasse l'estimation de 20 à 56 % : un tableau dynamique réserve plus de place que sa longueur pour amortir ses agrandissements, ce que l'estimation ne voit pas. La mesure empirique est donc la bonne référence ici, et l'écart est lui-même un argument en faveur des tableaux typés pour ce genre de structure.

Une remarque sur la grille : à densité constante, son nombre de cellules croît comme N. Dans un monde très grand et presque vide (un monde ouvert où les objets se concentrent en quelques zones), la grille dense paierait chaque cellule vide, alors que le hash et le quadtree n'occupent que ce qui est peuplé. Nos scènes ne mettent pas ce cas en évidence.

### 4.7 Réglage de la taille de cellule

![Taille de cellule et collisions](figures/cellsize-collisions.svg)

La grille et le hash ont un paramètre, la taille de cellule. Le balayage ([bench/cellSize.ts](../bench/cellSize.ts), N = 20 000) montre une courbe en U : trop petites, les cellules multiplient les inscriptions par objet ; trop grandes, elles contiennent trop d'objets à tester deux à deux. Entre la pire et la meilleure valeur testée, le temps de détection varie d'un facteur 3 à 7.

L'optimum se situe entre 3 et 4 diamètres moyens dans les quatre scénarios. Notre règle par défaut, deux fois le plus grand du diamètre moyen et de l'espacement moyen, donne 8,9 unités, à 4 % de l'optimum en uniforme homogène et meilleure que toutes les valeurs testées en amas variables. Elle est en revanche 26 % plus lente que l'optimum en amas homogènes, où la densité locale réclame des cellules plus petites. Une grille règle sa cellule pour une densité ; une scène qui mélange des zones de densités très différentes la met forcément en défaut quelque part. C'est exactement l'argument en faveur des structures adaptatives.

## 5. Confrontation entre théorie et mesures

Le tableau suivant met en regard l'exposant attendu et la pente log-log mesurée entre N = 2 000 et N = 50 000 (fourchette sur les quatre scénarios). Pour un coût en O(n log n), la pente locale attendue sur cet intervalle est d'environ 1,1, le facteur logarithmique ajoutant à peu près 1/ln n.

| Opération | Structure | Théorie | Pente mesurée |
|---|---|---|---|
| Collisions | Force brute | 2 | 1,94 à 2,01 |
| Collisions | Grille, hash | 1 | 1,03 à 1,15 |
| Collisions | Quadtree, kd-tree | 1 à 1,1 | 0,99 à 1,12 |
| Collisions | BVH | 1,1 | 1,16 à 1,31 |
| Collisions | Sweep and Prune | 1 (cas favorable) | 1,34 à 1,48 |
| Requête de zone | Force brute | 1 | 0,99 à 1,00 |
| Requête de zone | Grille, hash, quadtree, kd-tree | 0 (log n) | -0,01 à 0,23 |
| Requête de zone | Sweep and Prune | ? | 0,42 à 0,57 |
| Construction | Kd-tree, SAP | 1,1 | 1,07 à 1,19 |
| Construction | Quadtree | 1,1 | 1,31 à 1,42 |
| Mise à jour (100 % mobiles) | Grille, hash, quadtree, BVH | 1 | 0,59 à 1,20 |
| Mise à jour (100 % mobiles) | Kd-tree (reconstruction) | 1,1 | 1,10 à 1,17 |

Dans l'ensemble, la théorie prédit bien les mesures. La force brute est quadratique à 0,06 près, les structures à cellules et les arbres équilibrés sont linéaires pour les collisions et quasi constants pour les requêtes. Trois écarts méritent une explication.

**Le Sweep and Prune n'est pas linéaire, et c'est la théorie qui l'explique.** La complexité « O(n + recouvrements) » d'I-COLLIDE est exacte, mais le nombre de recouvrements selon x n'est pas proportionnel à n dans un monde carré. Un objet est comparé à tous ceux dont l'intervalle en x chevauche le sien, c'est-à-dire à tous les objets d'une bande verticale de largeur constante qui traverse tout le monde. À densité constante, la hauteur du monde vaut √(n/ρ), donc la bande contient O(√n) objets et le balayage coûte O(n·√n) : pente 1,5. Nous mesurons 1,34 à 1,48. Le même raisonnement donne une pente de 0,5 pour les requêtes (mesuré : 0,42 à 0,57) et explique le nombre d'échanges du tri par insertion, qui croît avec une pente mesurée de 1,51 (de 278 échanges par image à 500 objets à 287 000 à 50 000). Autrement dit, la cohérence temporelle tient, mais un monde 2D projeté sur un seul axe fabrique des voisins qui n'en sont pas. I-COLLIDE trie d'ailleurs sur les trois axes en 3D et ne compte un recouvrement que s'il existe sur tous ; notre version sur un seul axe est la plus simple, et elle en montre la limite.

**Le BVH croît un peu plus vite que prévu** (pente 1,16 à 1,31 pour les collisions, 0,21 à 0,36 pour les requêtes au lieu d'environ 0). Sa hauteur reste pourtant logarithmique (19 niveaux pour 50 000 objets, contre 15,6 pour un arbre parfait), donc l'arbre n'est pas dégénéré. Notre hypothèse est la localité mémoire : les nœuds sont alloués dans l'ordre des insertions et un parcours saute d'une zone mémoire à l'autre. Tant que l'arbre tient dans les caches du processeur (quelques centaines de kio à 5 000 objets), cela ne coûte rien ; à 50 000 objets (5 Mio de nœuds), chaque saut devient un défaut de cache. Le kd-tree, dont les nœuds sont rangés dans l'ordre de parcours, ne présente pas cette dérive. Nous n'avons pas mesuré les défauts de cache directement : c'est une hypothèse cohérente avec les chiffres, pas une démonstration.

**La construction du quadtree** a été discutée en 4.2 : la pente excessive vient de l'allocation de milliers de petits objets JavaScript, coût que la notation O ignore.

Enfin, les pentes de mise à jour de la grille (0,59 en uniforme homogène) sont plus faibles que 1 parce que les temps à petit N (0,1 à 0,4 ms) restent bruités malgré les répétitions. Au-delà de 5 000 objets, la croissance est bien linéaire.

## 6. Quel algorithme pour quel jeu ?

Aucune structure ne gagne partout, mais les mesures permettent de trancher selon le type de scène. Nous partons du cas le plus courant.

**Beaucoup d'objets mobiles de tailles comparables dans une arène bornée** (shoot'em up, bullet hell, jeu de tir en vue de dessus, survie à vagues d'ennemis) : la **grille uniforme**. Elle a la mise à jour la moins chère, la détection de collisions la plus rapide dans tous nos scénarios, et elle traite 50 000 objets mobiles en 4,5 ms par image, soit le quart du budget à 60 i/s. Elle demande un réglage de cellule, mais la règle « trois à quatre diamètres moyens » s'est montrée robuste.

**Simulation de particules ou de foules dans un monde non borné ou très creux** (fluides par particules, nuées, monde procédural infini) : le **spatial hash**. Dans nos mondes bornés, il est 1,2 à 2,2 fois plus lent que la grille en requêtes comme en collisions (à égalité seulement dans le scénario le plus dense) et occupe plus de mémoire, donc il ne se justifie pas si la grille suffit. Son intérêt est ailleurs : il fonctionne sans bornes et sa mémoire ne dépend que du nombre d'objets, ce qui est la motivation de Teschner et al. pour des objets déformables qui se déplacent librement.

**Scène statique ou quasi statique interrogée intensivement** (décor d'un niveau, points de couvert pour l'IA, objets ramassables, sélection des objets visibles) : le **kd-tree**. C'est le plus rapide en kNN dans tous les scénarios (environ 2 µs, indépendamment de N et de la répartition), parmi les plus rapides en requête de zone, et l'un des plus sobres en mémoire (23 octets par objet). Sa reconstruction à 20 ms l'exclut en revanche des scènes où les objets bougent : dès 10 % d'objets mobiles, il paie le prix plein.

**Répartition très hétérogène dont on ne maîtrise pas la densité** (jeu de stratégie en temps réel avec des armées qui se regroupent et se dispersent, carte avec villes denses et campagne vide) : le **quadtree lâche** est un compromis honnête. Il est rarement le premier, mais il n'a pas de paramètre à régler, s'adapte à la densité, garde un kNN stable dans les amas (4,9 µs, légèrement devant les 5,0 µs de la grille) et se met à jour de façon incrémentale. Les mesures ne lui donnent toutefois pas l'avantage net qu'on pourrait attendre : la grille bien réglée reste plus rapide en collisions même en amas. Il nous semble que son vrai terrain est celui où la densité varie dans le temps et l'espace au point qu'aucune taille de cellule ne convienne, cas que nos scènes n'ont qu'effleuré (le réglage automatique y perdait 26 %).

**Peu d'entités** (jeu de plateforme, jeu de puzzle, quelques centaines d'objets) : la **force brute** suffit. À 500 objets, la détection complète prend 0,5 ms. Le gain d'une structure ne vaut pas la complexité qu'elle ajoute.

**Le cas des bonus.** Le **Sweep and Prune** a la mise à jour la moins chère à 100 % de mobilité et la mémoire la plus faible, mais ses requêtes et ses collisions croissent en O(n^1,5) dans un monde carré. Le raisonnement de la partie 5 suggère qu'il serait au contraire très bon dans un monde allongé selon x (jeu à défilement horizontal, course), où la bande verticale contient peu d'objets ; nous ne l'avons pas mesuré. Le **BVH dynamique**, enfin, est le moins performant de nos mesures pour une détection complète à chaque image. Ce n'est pas l'usage pour lequel Box2D l'a conçu : un moteur physique garde en mémoire les paires déjà connues et n'interroge l'arbre que pour les objets dont la boîte élargie a changé, soit 8 % des objets par image chez nous. Notre comparaison, qui recalcule toutes les paires, ne lui rend donc pas justice ; il reste le bon choix quand les objets ont des formes et des tailles quelconques et que la plupart sont immobiles.

En pratique, un moteur gagne à **combiner** : une structure statique (kd-tree) pour le décor, construite une fois au chargement du niveau, et une grille pour les entités mobiles. Nos mesures de mobilité vont dans ce sens, puisque la grille paie en proportion des objets qui bougent et le kd-tree ne paie rien tant que rien ne bouge.

## 7. Limites et perspectives

Plusieurs choix limitent la portée des conclusions. Les mesures viennent d'une seule machine, un portable dont la fréquence varie avec la charge et la température ; les médianes atténuent ce bruit sans l'éliminer, surtout sous la milliseconde. JavaScript ajoute un compilateur à la volée et un ramasse-miettes : les rapports entre structures devraient tenir dans un langage compilé, pas les valeurs absolues. Les scènes ont une densité constante et une seule taille de requête ; un monde de taille fixe de plus en plus peuplé aurait donné d'autres courbes. Les requêtes sont centrées sur des objets, ce qui favorise les scénarios en amas (on interroge là où il y a du monde).

Nous n'avons pas traité la 3D ni la parallélisation, proposées en bonus. La grille et le hash s'étendent directement en 3D (un indice de plus), le quadtree devient un octree, et l'article de Karras (2012) montre comment construire BVH, octrees et kd-trees en parallèle sur GPU à partir de codes de Morton. Une détection de collisions par grille se parallélise aussi naturellement, chaque cellule pouvant être traitée par un fil différent.

Trois améliorations ciblées seraient intéressantes à mesurer : un cache de paires pour le BVH, à la manière de Box2D, qui le remettrait dans son usage réel ; un Sweep and Prune sur deux axes, qui ne retiendrait que les recouvrements sur x et sur y ; et un rangement des nœuds du BVH dans l'ordre de parcours, pour vérifier l'hypothèse de localité mémoire.

## 8. Conclusion

La question était de savoir quelle structure choisir selon la scène. Nos mesures donnent une réponse plus tranchée que nous ne l'attendions : pour des objets mobiles, la **grille uniforme** bien réglée est la meilleure dans tous les scénarios testés, y compris en amas et avec des tailles qui varient d'un facteur 32. Elle combine une mise à jour parmi les moins chères et la détection la plus rapide, et traite 50 000 objets mobiles en 4,5 ms par image en répartition uniforme. Pour des scènes statiques interrogées souvent, surtout en plus proches voisins, le **kd-tree** est imbattable, mais sa reconstruction le disqualifie dès que les objets bougent.

Ce qu'on retient aussi, c'est que la complexité asymptotique ne suffit pas à choisir. Le Sweep and Prune est « linéaire plus les recouvrements », et devient O(n^1,5) dans un monde carré. Le BVH est « logarithmique », et souffre de sa mémoire dispersée. Le quadtree est adaptatif, mais n'a battu la grille que là où la densité locale prenait la grille en défaut. La théorie explique tous ces écarts après coup ; seule la mesure permettait de les voir.

## Références

Bentley, J. L. (1975). Multidimensional binary search trees used for associative searching. *Communications of the ACM*, 18(9), 509-517.

Cohen, J. D., Lin, M. C., Manocha, D., & Ponamgi, M. (1995). I-COLLIDE: an interactive and exact collision detection system for large-scale environments. *Proceedings of the 1995 Symposium on Interactive 3D Graphics*, 189-196.

Finkel, R. A., & Bentley, J. L. (1974). Quad trees: a data structure for retrieval on composite keys. *Acta Informatica*, 4(1), 1-9.

Friedman, J. H., Bentley, J. L., & Finkel, R. A. (1977). An algorithm for finding best matches in logarithmic expected time. *ACM Transactions on Mathematical Software*, 3(3), 209-226.

Karras, T. (2012). Maximizing parallelism in the construction of BVHs, octrees, and k-d trees. *Proceedings of High Performance Graphics 2012*, 33-37.

Teschner, M., Heidelberger, B., Müller, M., Pomeranets, D., & Gross, M. (2003). Optimized spatial hashing for collision detection of deformable objects. *Proceedings of Vision, Modeling, and Visualization 2003*, 47-54.

Catto, E. Box2D, moteur physique 2D, classe `b2DynamicTree` (arbre AABB dynamique). Code source ouvert, https://github.com/erincatto/box2d.
