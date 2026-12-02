import { SourceChunk } from "./segmentation.js";
import { Span } from "./types.js";

export const STOPWORDS = new Set([
  "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
  "any", "are", "aren't", "as", "at", "be", "because", "been", "before", "being",
  "below", "between", "both", "but", "by", "can", "can't", "cannot", "could",
  "did", "do", "does", "doing", "down", "during", "each", "few", "for", "from",
  "further", "had", "has", "have", "having", "he", "her", "here", "hers", "herself",
  "him", "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its",
  "itself", "let's", "me", "more", "most", "my", "myself", "of", "off", "on",
  "once", "only", "or", "other", "ought", "our", "ours", "ourselves", "out",
  "over", "own", "same", "she", "should", "so", "some", "such", "than", "that",
  "the", "their", "theirs", "them", "themselves", "then", "there", "these", "they",
  "this", "those", "through", "to", "too", "under", "until", "up", "very", "was",
  "we", "were", "what", "when", "where", "which", "while", "who", "whom", "why",
  "with", "would", "you", "your", "yours", "yourself", "yourselves",
]);

export function tokenize(text: string, lower = true): string[] {
  const target = lower ? text.toLowerCase() : text;
  return target.match(/\b[a-zA-Z0-9_-]+\b/g) ?? [];
}

export function contentTokens(text: string): string[] {
  return tokenize(text).filter((t) => !STOPWORDS.has(t) && t.length > 1);
}

export function computeBm25Score(
  queryTokens: string[],
  docTokens: string[],
  avgDocLen: number,
  idfMap: Map<string, number>,
  k1 = 1.5,
  b = 0.75,
): number {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0.0;

  const docLen = docTokens.length;
  const docFreqs = new Map<string, number>();
  for (const tok of docTokens) {
    docFreqs.set(tok, (docFreqs.get(tok) ?? 0) + 1);
  }

  let score = 0.0;
  for (const token of queryTokens) {
    const tf = docFreqs.get(token);
    if (!tf) continue;
    const idf = idfMap.get(token) ?? 1.0;
    const num = tf * (k1 + 1);
    const den = tf + k1 * (1 - b + b * (docLen / (avgDocLen || 1.0)));
    score += idf * (num / den);
  }
  return score;
}

export function computeLongestCommonSubsequence(a: string[], b: string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return 0;

  let prev = new Array<number>(n + 1).fill(0);
  let curr = new Array<number>(n + 1).fill(0);

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      if (a[i] === b[j]) {
        curr[j + 1] = prev[j] + 1;
      } else {
        curr[j + 1] = curr[j] > prev[j + 1] ? curr[j] : prev[j + 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }
  return prev[n];
}

export interface AttributionMatch {
  score: number;
  bestSourceIdx: number | null;
  bestSourceSpan: Span | null;
}

/**
 * Fast in-memory inverted index for sub-millisecond claim attribution.
 */
export class AttributionIndex {
  readonly chunks: SourceChunk[];
  readonly docTokens: string[][];
  readonly rawTokens: string[][];
  readonly avgDocLen: number;
  readonly idfMap: Map<string, number>;

  constructor(sourceChunks: SourceChunk[]) {
    this.chunks = sourceChunks;
    this.docTokens = sourceChunks.map((c) => contentTokens(c.span.text));
    this.rawTokens = sourceChunks.map((c) => tokenize(c.span.text));

    const totalDocs = Math.max(sourceChunks.length, 1);
    let totalLen = 0;
    const df = new Map<string, number>();

    for (const dt of this.docTokens) {
      totalLen += dt.length;
      for (const tok of new Set(dt)) {
        df.set(tok, (df.get(tok) ?? 0) + 1);
      }
    }

    this.avgDocLen = totalLen / totalDocs;
    this.idfMap = new Map<string, number>();
    for (const [tok, count] of df.entries()) {
      this.idfMap.set(tok, Math.log(1.0 + (totalDocs - count + 0.5) / (count + 0.5)));
    }
  }

  attributeClaim(claimText: string): AttributionMatch {
    const cTokens = contentTokens(claimText);
    if (cTokens.length === 0) {
      return { score: 1.0, bestSourceIdx: null, bestSourceSpan: null };
    }

    const rawCTokens = tokenize(claimText);
    const claimSet = new Set(cTokens);
    const totalC = claimSet.size;

    let bestScore = 0.0;
    let bestIdx: number | null = null;
    let bestSpan: Span | null = null;

    for (let i = 0; i < this.chunks.length; i++) {
      const { docIndex, span } = this.chunks[i];
      const dTokens = this.docTokens[i];
      if (dTokens.length === 0) continue;

      const docSet = new Set(dTokens);
      let hits = 0;
      for (const t of claimSet) {
        if (docSet.has(t)) hits++;
      }

      const overlapRatio = hits / totalC;
      const lcsLen = computeLongestCommonSubsequence(rawCTokens, this.rawTokens[i]);
      const lcsRatio = lcsLen / Math.max(rawCTokens.length, 1);
      const bm25 = computeBm25Score(cTokens, dTokens, this.avgDocLen, this.idfMap);
      const normBm25 = Math.min(bm25 / (cTokens.length * 2.5 || 1.0), 1.0);

      const composite = 0.5 * overlapRatio + 0.3 * lcsRatio + 0.2 * normBm25;
      if (composite > bestScore) {
        bestScore = composite;
        bestIdx = docIndex;
        bestSpan = span;
      }
    }

    return {
      score: Math.min(Math.max(bestScore, 0.0), 1.0),
      bestSourceIdx: bestIdx,
      bestSourceSpan: bestSpan,
    };
  }
}
