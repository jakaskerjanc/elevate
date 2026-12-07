// Place search over the prebuilt index (web/public/places.json, made by
// web/scripts/build-places.ts): matching that ignores case and diacritics, ranked by how well the
// name matches plus how important the place is.
import { isKind, type Kind } from "./kinds.ts";

/** One place in the index file: [name, kind, lon×1e5, lat×1e5, ele, importance, zoom?, near?, aliases?] */
export type IndexRow = [string, string, number, number, number | null, number, (number | null)?, (string | null)?, (string | null)?];
export interface IndexFile { version: 1; source: string; places: IndexRow[] }

export interface Place {
  name: string;
  kind: Kind;
  lngLat: [number, number];
  ele?: number;
  /** 0-100, see importance() in web/scripts/place-tags.ts */
  importance: number;
  /** Zoom that shows the whole place (large lakes, valleys); otherwise the kind's zoom. */
  zoom?: number;
  /** The nearest town, to tell apart places with the same name. */
  near?: string;
  aliases: string[];
}

export interface SearchResult {
  place: Place;
  score: number;
  /** The alias that matched, when the name itself did not. */
  alias?: string;
}

export function parseIndex(file: IndexFile): Place[] {
  if (file.version !== 1) throw new Error(`unknown place index version ${file.version}`);
  return file.places.flatMap(([name, kind, x, y, ele, importance, zoom, near, aliases]) =>
    isKind(kind)
      ? [{
          name,
          kind,
          lngLat: [x / 1e5, y / 1e5] as [number, number],
          ele: ele ?? undefined,
          importance,
          zoom: zoom ?? undefined,
          near: near ?? undefined,
          aliases: aliases ? aliases.split(";") : [],
        }]
      : [],
  );
}

// ---------------------------------------------------------------- normalising
// Letters that Unicode does not decompose into a base letter and a mark.
const FOLD: Record<string, string> = { đ: "d", ð: "d", ł: "l", ø: "o", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th" };

/** Lower case, no diacritics ("Vršič" → "vrsic"), punctuation as spaces, single spaces. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đðłøßæœıþ]/g, (c) => FOLD[c])
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// ---------------------------------------------------------------- matching
/** Match scores (0-100). Search ranks by match score plus importance (0-100). */
export const SCORE = {
  exact: 100, // "triglav" → Triglav
  prefix: 85, // "trigl" → Triglav; "kranj" → Kranjska Gora
  word: 85, // every query word is a whole word of the name: "vrsic" → Prelaz Vršič
  stem: 75, // the same word in another case: "kredarica" → Dom na Kredarici
  wordPrefix: 70, // every query word starts a word of the name: "jez bohi" → Bohinjsko jezero
  substring: 40, // "glav" → Triglav (3+ letters)
  fuzzy: 35, // one typo in a word of 4+ letters (two in 8+): "triglaw" → Triglav
  /** Subtracted when only an alias (alt_name, name:en, ...) matched. */
  aliasPenalty: 5,
} as const;

/** Prepared query: its normalised form and words. */
export interface Query { text: string; words: string[] }
export const prepareQuery = (q: string): Query => {
  const text = normalize(q);
  return { text, words: text ? text.split(" ") : [] };
};

const VOWEL = /[aeiouy]$/;
/** Slovene inflects names (Kredarica, na Kredarici): compare words without a final vowel. */
const stem = (w: string) => (w.length >= 5 ? w.replace(VOWEL, "") : w);

/** How well one query word matches one name word (a SCORE value, or 0). */
function wordScore(q: string, w: string): number {
  if (w === q) return SCORE.word;
  if (w.startsWith(q)) return SCORE.wordPrefix;
  // Other endings and typos only for words with the same first letter: cheap to check, and the
  // first letter is rarely the mistyped one.
  if (q.length < 4 || q[0] !== w[0]) return 0;
  if (q.length >= 5 && stem(q) === stem(w)) return SCORE.stem;
  if (withinEdits(q, w.slice(0, q.length + 1), q.length >= 8 ? 2 : 1)) return SCORE.fuzzy;
  return 0;
}

/** Score of a normalised name (and its words) against a query; 0 if it does not match. */
export function matchName(name: string, words: readonly string[], q: Query): number {
  if (!q.text) return 0;
  if (name === q.text) return SCORE.exact;
  if (name.startsWith(q.text)) return SCORE.prefix;
  // Every query word must match a different word of the name; the weakest one counts.
  let total = Infinity;
  const used = new Set<number>();
  for (const qw of q.words) {
    let best = 0;
    let bestAt = -1;
    for (let i = 0; i < words.length; i++) {
      if (used.has(i)) continue;
      const s = wordScore(qw, words[i]);
      if (s > best) [best, bestAt] = [s, i];
    }
    if (!best) {
      total = 0;
      break;
    }
    used.add(bestAt);
    total = Math.min(total, best);
  }
  if (total) return total;
  if (q.text.length >= 3 && name.includes(q.text)) return SCORE.substring;
  return 0;
}

/**
 * Whether `a` can be turned into a prefix of `b` with at most `max` single-letter edits
 * (insert, delete, substitute). `b` is already cut to about `a`'s length.
 */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max + 1) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  // a fully consumed against any prefix of b
  return Math.min(...prev) <= max;
}

// ---------------------------------------------------------------- the index
interface Prepared { place: Place; names: { text: string; words: string[]; alias?: string }[] }

export class PlaceIndex {
  readonly places: readonly Place[];
  private readonly prepared: Prepared[];

  constructor(places: readonly Place[]) {
    this.places = places;
    this.prepared = places.map((place) => ({
      place,
      names: [place.name, ...place.aliases].map((n, i) => {
        const text = normalize(n);
        return { text, words: text.split(" "), alias: i ? n : undefined };
      }),
    }));
  }

  search(query: string, limit = 8): SearchResult[] {
    const q = prepareQuery(query);
    if (!q.text) return [];
    const results: SearchResult[] = [];
    for (const p of this.prepared) {
      let best = 0;
      let alias: string | undefined;
      for (const n of p.names) {
        const s = matchName(n.text, n.words, q) - (n.alias ? SCORE.aliasPenalty : 0);
        if (s > best) [best, alias] = [s, n.alias];
      }
      // An alias that the name already contains ("Monte Ursic / Vršič", name:sl "Vršič") adds nothing.
      if (alias && p.names[0].text.includes(normalize(alias))) alias = undefined;
      if (best > 0) results.push({ place: p.place, score: best + p.place.importance, alias });
    }
    results.sort((a, b) => b.score - a.score || a.place.name.length - b.place.name.length || a.place.name.localeCompare(b.place.name));
    return results.slice(0, limit);
  }
}
