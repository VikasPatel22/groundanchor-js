import { Violation, ViolationType } from "./types.js";

export const NEGATION_TOKENS = new Set([
  "not", "no", "never", "neither", "nor", "none", "nobody", "nowhere",
  "cannot", "can't", "won't", "don't", "doesn't", "didn't", "isn't",
  "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't",
  "unsupported", "prohibited", "banned", "disabled", "disallowed",
  "lacks", "without", "impossible", "fails", "failed", "refuses",
]);

export const AFFIRMATIVE_TOKENS = new Set([
  "supported", "allowed", "enabled", "capable", "provides", "features",
  "guarantees", "always", "possible", "succeeds", "includes",
]);

/**
 * Returns true if affirmative, false if negated (handles double negatives cleanly).
 */
export function extractPolarityState(text: string): boolean {
  const words = text.toLowerCase().match(/\b[a-z']+\b/g) ?? [];
  let negCount = 0;
  for (const w of words) {
    if (NEGATION_TOKENS.has(w)) negCount++;
  }
  return negCount % 2 === 0;
}

/**
 * Detects contradiction when claim and best-matching source chunk have opposite polarity
 * over shared domain concepts.
 */
export function detectPolarityInversion(
  claimText: string,
  sourceChunkText: string,
  overlapRatio: number,
): Violation | null {
  if (overlapRatio < 0.4) {
    return null;
  }

  const claimPos = extractPolarityState(claimText);
  const srcPos = extractPolarityState(sourceChunkText);

  if (claimPos !== srcPos) {
    const cWords = new Set(
      (claimText.toLowerCase().match(/\b[a-z]{3,}\b/g) ?? []).filter((w) => !NEGATION_TOKENS.has(w)),
    );
    const sWords = new Set(
      (sourceChunkText.toLowerCase().match(/\b[a-z]{3,}\b/g) ?? []).filter((w) => !NEGATION_TOKENS.has(w)),
    );

    const shared = Array.from(cWords).filter((w) => sWords.has(w));
    if (shared.length >= 2) {
      const direction = claimPos
        ? "Claim is affirmative but source is negative"
        : "Claim is negative but source is affirmative";
      const snippet =
        sourceChunkText.length > 120 ? `${sourceChunkText.slice(0, 120)}...` : sourceChunkText;
      return {
        type: ViolationType.POLARITY_INVERSION,
        severity: "critical",
        message: `Polarity inversion detected: ${direction} for shared concepts (${shared.sort().slice(0, 4).join(", ")}).`,
        offendingText: claimText,
        claimSpan: null,
        sourceReference: snippet,
      };
    }
  }

  return null;
}
