/**
 * Roughly how a word sounds, so differently spelled words can be compared: "kart" and
 * "cart" are the same. Made for English and for Indian names in English letters.
 */
export function sound(word: string): string {
  return word
    .replace(/([^eo])\1+/g, '$1')
    .replace(/tion/g, 'San')
    .replace(/ph/g, 'f')
    .replace(/sch|sh/g, 'S')
    .replace(/ch/g, 'C')
    .replace(/([bdgjkt])h/g, '$1')
    .replace(/ck|q(?!u)/g, 'k')
    .replace(/qu/g, 'kv')
    .replace(/x/g, 'ks')
    .replace(/w(?=[aeiou])/g, 'v')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/(.[^aeiou])e$/, '$1')
    .replace(/([aeiou])h(?![aeiou])/g, '$1')
    .replace(/ee|ea|ie|ey/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/ow|oa|au|aw/g, 'o')
    .replace(/ai|ay|ei/g, 'e')
    .replace(/y(?![aeiou])/g, 'i');
}
