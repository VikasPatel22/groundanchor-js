import { Span } from "./types.js";

const ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "vs", "etc", "fig", "al",
  "inc", "corp", "co", "ltd", "dept", "univ", "jan", "feb", "mar", "apr",
  "jun", "jul", "aug", "sep", "oct", "nov", "dec", "approx", "est", "min",
  "max", "avg", "no", "nos", "vol", "vols", "rev", "ed", "pp", "sec", "secs",
]);

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

/**
 * Extracts individual sentences/propositions from text with exact character spans
 * without splitting on decimals, URLs, or common abbreviations.
 */
export function extractSpans(text: string): Span[] {
  if (!text || !text.trim()) return [];

  const spans: Span[] = [];
  const length = text.length;
  let idx = 0;

  while (idx < length) {
    while (idx < length && isWhitespace(text[idx])) idx++;
    if (idx >= length) break;

    const start = idx;
    let sentenceEnd = length;

    while (idx < length) {
      const ch = text[idx];
      if (ch === "." || ch === "?" || ch === "!") {
        if (ch === "." && idx > 0 && idx + 1 < length && isDigit(text[idx - 1]) && isDigit(text[idx + 1])) {
          idx++;
          continue;
        }

        const precedingMatch = /\b([a-zA-Z]{1,6})$/.exec(text.slice(start, idx));
        if (precedingMatch) {
          const word = precedingMatch[1].toLowerCase();
          if (ABBREVIATIONS.has(word) || word.length === 1) {
            idx++;
            continue;
          }
        }

        while (idx + 1 < length && (text[idx + 1] === "." || text[idx + 1] === "?" || text[idx + 1] === "!")) {
          idx++;
        }

        if (idx + 1 >= length || isWhitespace(text[idx + 1])) {
          sentenceEnd = idx + 1;
          idx++;
          break;
        }
      } else if (ch === "\n") {
        if (idx + 1 < length && text[idx + 1] === "\n") {
          sentenceEnd = idx;
          idx += 2;
          break;
        }
        if (idx + 1 < length && "-*•>0123456789".includes(text[idx + 1])) {
          sentenceEnd = idx;
          idx++;
          break;
        }
      }

      idx++;
    }

    const slice = text.slice(start, sentenceEnd);
    const trimmed = slice.trim();
    if (trimmed) {
      const leadingWs = slice.length - slice.trimStart().length;
      const trailingWs = slice.length - slice.trimEnd().length;
      const exactStart = start + leadingWs;
      const exactEnd = sentenceEnd - trailingWs;
      spans.push({
        start: exactStart,
        end: exactEnd,
        text: text.slice(exactStart, exactEnd),
      });
    }
  }

  return spans;
}

export interface SourceChunk {
  docIndex: number;
  span: Span;
}

/**
 * Deconstructs source documents into paragraph-level and sentence-level evidence chunks.
 */
export function chunkSourceDocuments(sources: string[]): SourceChunk[] {
  const chunks: SourceChunk[] = [];

  for (let docIdx = 0; docIdx < sources.length; docIdx++) {
    const docText = sources[docIdx];
    if (!docText || !docText.trim()) continue;

    const parts = docText.split(/(\n\s*\n)/);
    let currentOffset = 0;

    for (const part of parts) {
      const stripped = part.trim();
      if (stripped && part.trim().length > 0) {
        const pStart = docText.indexOf(stripped, currentOffset);
        if (pStart >= 0) {
          const pEnd = pStart + stripped.length;
          chunks.push({ docIndex: docIdx, span: { start: pStart, end: pEnd, text: stripped } });

          const subSpans = extractSpans(stripped);
          for (const s of subSpans) {
            chunks.push({
              docIndex: docIdx,
              span: { start: pStart + s.start, end: pStart + s.end, text: s.text },
            });
          }
        }
      }
      currentOffset += part.length;
    }
  }

  return chunks;
}
