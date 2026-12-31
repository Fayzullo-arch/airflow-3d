// Katalog qidiruvi: lotin / kirill, o' va g' belgilari, x / h, ts / s farqi va bitta-ikkita harf xatosi e'tiborga olinmaydi
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };

export function foldText(text: string): string {
  return text.toLowerCase().replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c).replace(/[‘’ʻʼ'`´]/g, '').replace(/ts|c(?!h)/g, 's').replace(/x/g, 'h').replace(/w/g, 'v').replace(/([a-z])\1+/g, '$1');
}
const wordsOf = (text: string): string[] => foldText(text).split(/[^a-z0-9]+/).filter(Boolean);

// So'z boshiga nisbatan tahrir masofasi (Levenshtein): foydalanuvchi so'zni oxirigacha yozmagan bo'lishi mumkin
function prefixDistance(token: string, word: string): number {
  let row = Array.from({ length: word.length + 1 }, (_, k) => k);
  for (let i = 1; i <= token.length; i++) {
    const next = [i];
    for (let k = 1; k <= word.length; k++) next[k] = Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (token[i - 1] === word[k - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(...row);
}

export interface Findable { name: string; also: string }
const rate = (token: string, words: string[], start: number, inside: number) => (words.some((w) => w.startsWith(token)) ? start : token.length > 2 && words.some((w) => w.includes(token)) ? inside : 0);

// Avval aniq mosliklar (nom > boshqa nomlari); bitta ham bo'lmasa, harf xatosi bilan yozilganlari
export function searchItems<T extends Findable>(items: T[], query: string): T[] {
  const tokens = wordsOf(query);
  if (!tokens.length) return items;
  const rows = items.map((item) => ({ item, name: wordsOf(item.name), also: wordsOf(item.also) }));
  const pick = (score: (token: string, row: (typeof rows)[number]) => number) => rows
    .map((row) => { const list = tokens.map((token) => score(token, row)); return { item: row.item, sum: list.every((v) => v > 0) ? list.reduce((a, b) => a + b, 0) : 0 }; })
    .filter((r) => r.sum > 0).sort((a, b) => b.sum - a.sum).map((r) => r.item);
  const exact = pick((token, { name, also }) => Math.max(rate(token, name, 6, 4), rate(token, also, 5, 3)));
  if (exact.length) return exact;
  return pick((token, { name, also }) => {
    const spare = token.length > 6 ? 2 : token.length > 3 ? 1 : 0, off = Math.min(...[...name, ...also].filter((w) => w[0] === token[0] || spare > 1).map((w) => prefixDistance(token, w)));
    return off <= spare ? 3 - off : 0;
  });
}
