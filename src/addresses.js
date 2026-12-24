// Addresses such as `/players/7WHD2XQ-ada`: a key that never changes, then a name for people to read.
// Only the key is used to look things up, so a link keeps working after a rename.

export function randomText(length, characters) {
  const fair = 256 - 256 % characters.length;
  let text = '';
  while (text.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < fair && text.length < length) text += characters[byte % characters.length];
  return text;
}

// No two of these look alike, and without vowels, K, or the 3 and 4 that stand in for E and A, keys don't spell rude words.
const CHARACTERS = 'CDFHJMNPQRTWX256789', LENGTH = 7;
const KEY = new RegExp(`^([${CHARACTERS}]{${LENGTH}})(-|$)`, 'i');
export const randomKey = () => randomText(LENGTH, CHARACTERS);
// The key at the start of an address, in either case, or undefined when there is none.
export const keyIn = address => address.match(KEY)?.[1].toUpperCase();

// Letters that don't come apart into a plain letter and an accent.
const PLAIN = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ð: 'd', đ: 'd', þ: 'th', ł: 'l', ı: 'i' };
const MAX_NAME = 40;
// The part of an address after `/players/` or the like. A name with no letters or digits to show leaves only the key.
export function addressFor(key, name) {
  const plain = name.normalize('NFKD').toLowerCase().replace(/[\p{M}'’]/gu, '').replace(/[ßæœøðđþłı]/g, letter => PLAIN[letter]);
  const words = (plain.match(/[a-z0-9]+/g) ?? []).join('-').slice(0, MAX_NAME).replace(/-$/, '');
  return words ? `${key}-${words}` : key;
}
