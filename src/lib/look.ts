// Colores de cada producto (el "color del cajón") y del cartelito de precio.

const TONES: [RegExp, string][] = [
  [/tomate|morron-rojo|frutilla|granada|manzana-roja|rabanito|remolacha|ciruela|jalapeno/, "red"],
  [/zanahoria|naranja|mandarina|calabaza|cabutia|batata|boniato|papaya|mango|maracuya|pomelo/, "orange"],
  [/banana|platano|limon|anana|morron-amarillo|choclo|melon|cherry-amarillo|huevos|papa|papines|jengibre|ajo/, "yellow"],
  [/berenjena|repollo-rojo|lechuga-morada|uva-negra|arandanos|cebolla-morada|flores/, "purple"],
  [/champinones|portobello|girgolas|cebolla|endivias|brote|pera|kiwi/, "sand"],
];

export function tone(slug: string): string {
  for (const [re, t] of TONES) if (re.test(slug)) return t;
  return "green";
}

const TAGS = ["fluo-yellow", "fluo-orange", "fluo-pink", "fluo-green"];

/** Cartulina del cartelito: varía para que la góndola no se vea igual. */
export function tag(i: number): string {
  return TAGS[i % TAGS.length];
}
