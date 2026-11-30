/**
 * Tests géométriques élémentaires utilisés par toutes les structures.
 *
 * Les objets du monde sont des disques (centre + rayon). Les fonctions
 * prennent des nombres plutôt que des objets pour éviter toute allocation
 * dans les boucles chaudes.
 */

/** Le disque (x, y, r) intersecte-t-il le rectangle fermé [minX, maxX] x [minY, maxY] ? */
export function discIntersectsRect(
  x: number, y: number, r: number,
  minX: number, minY: number, maxX: number, maxY: number,
): boolean {
  const cx = x < minX ? minX : x > maxX ? maxX : x;
  const cy = y < minY ? minY : y > maxY ? maxY : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Deux disques se touchent-ils ou se recouvrent-ils ? */
export function discsOverlap(
  x1: number, y1: number, r1: number,
  x2: number, y2: number, r2: number,
): boolean {
  const dx = x1 - x2;
  const dy = y1 - y2;
  const rr = r1 + r2;
  return dx * dx + dy * dy <= rr * rr;
}

/** Carré de la distance entre un point et un rectangle (0 si le point est dedans). */
export function pointRectDist2(
  px: number, py: number,
  minX: number, minY: number, maxX: number, maxY: number,
): number {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
  return dx * dx + dy * dy;
}

/** Deux rectangles fermés se chevauchent-ils ? */
export function rectsOverlap(
  aMinX: number, aMinY: number, aMaxX: number, aMaxY: number,
  bMinX: number, bMinY: number, bMaxX: number, bMaxY: number,
): boolean {
  return aMinX <= bMaxX && bMinX <= aMaxX && aMinY <= bMaxY && bMinY <= aMaxY;
}

/** Plus petit nombre premier supérieur ou égal à n (taille des tables de hachage). */
export function nextPrime(n: number): number {
  let c = Math.max(2, Math.ceil(n));
  for (;;) {
    let prime = true;
    for (let d = 2; d * d <= c; d++) {
      if (c % d === 0) {
        prime = false;
        break;
      }
    }
    if (prime) return c;
    c++;
  }
}
