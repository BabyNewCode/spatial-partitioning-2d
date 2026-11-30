/**
 * Estimation analytique de l'occupation mémoire.
 *
 * V8 ne donne pas la taille d'un objet isolé. On estime donc la mémoire de
 * chaque structure à partir de son contenu, avec les tailles suivantes
 * (Node.js 64 bits, sans compression de pointeurs, configuration par défaut) :
 *  - tableau typé : sa taille en octets (byteLength), en-tête négligé ;
 *  - tableau JS : objet JSArray (32 o) + en-tête du FixedArray (16 o)
 *    + 8 o par case (valeur « taguée ») ;
 *  - objet JS : en-tête (24 o) + 8 o par propriété.
 *
 * La capacité réelle d'un tableau JS dépasse souvent sa longueur (croissance
 * par paliers d'environ 1,5x), l'estimation est donc plutôt basse. Le banc de
 * mesure la recoupe avec la variation de `process.memoryUsage().heapUsed`.
 */
export const JS_ARRAY_HEADER = 48;
export const TAGGED_SLOT = 8;
export const JS_OBJECT_HEADER = 24;

/** Taille estimée d'un tableau JS de `length` cases. */
export function jsArrayBytes(length: number): number {
  return JS_ARRAY_HEADER + TAGGED_SLOT * length;
}

/** Taille estimée d'un objet JS à `fields` propriétés. */
export function jsObjectBytes(fields: number): number {
  return JS_OBJECT_HEADER + TAGGED_SLOT * fields;
}
