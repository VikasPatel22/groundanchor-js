import { EntityAnchor, Span, Violation, ViolationType } from "./types.js";

const MAGNITUDES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  thousands: 1e3,
  m: 1e6,
  million: 1e6,
  millions: 1e6,
  b: 1e9,
  billion: 1e9,
  billions: 1e9,
  t: 1e12,
  trillion: 1e12,
  trillions: 1e12,
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "₹": "INR",
};

const CURRENCY_WORDS: Record<string, string> = {
  dollar: "USD",
  dollars: "USD",
  euro: "EUR",
  euros: "EUR",
  pound: "GBP",
  pounds: "GBP",
  yen: "JPY",
  rupee: "INR",
  rupees: "INR",
};

const CURRENCY_REGEX =
  /([\$€£¥₹])\s*(\d+(?:[.,]\d+)?)\s*(k|m|b|t|thousand|million|billion|trillion)?\b|(\d+(?:[.,]\d+)?)\s*(k|m|b|t|thousand|million|billion|trillion)?\s*(dollars?|euros?|pounds?|yen|rupees?)\b/gi;

const PERCENTAGE_REGEX = /(\d+(?:[.,]\d+)?)\s*(?:%|\bpercent\b|\bpercentage\b)/gi;

const METRIC_REGEX =
  /\b(\d+(?:[.,]\d+)?)\s*(ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|fps|hz|ghz|mhz|kb|mb|gb|tb|km|miles|kg|lbs|steps?)\b/gi;

const DATE_REGEX =
  /\b(Q[1-4]\s*(?:20\d\d|19\d\d)?)\b|\b((?:19|20)\d\d(?:-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))?)\b|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*((?:19|20)\d\d)?\b/gi;

const PURE_NUMBER_REGEX = /(?<!\w)([-+]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[-+]?\d+(?:\.\d+)?)(?!\w)/g;
const PROPER_NOUN_REGEX = /\b([A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+)*)\b/g;

const COMMON_STOPS = new Set([
  "The", "A", "An", "This", "That", "These", "Those", "It", "They", "We",
  "In", "On", "At", "For", "However", "Therefore", "Moreover",
]);

function parseMagnitude(valueStr: string, magStr?: string): number {
  const clean = valueStr.replace(/,/g, "");
  const base = Number.parseFloat(clean);
  if (magStr) {
    const mult = MAGNITUDES[magStr.toLowerCase()] ?? 1.0;
    return base * mult;
  }
  return base;
}

function normalizedEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA);
    const keysB = Object.keys(recB);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => recA[k] === recB[k]);
  }
  return false;
}

function numericValue(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "object" && v !== null) {
    const rec = v as Record<string, unknown>;
    if (typeof rec.amount === "number") return rec.amount;
    if (typeof rec.value === "number") return rec.value;
  }
  return 0;
}

/**
 * Extracts structured factual anchors (currencies, percentages, metrics, dates, numbers, proper nouns).
 */
export function extractEntityAnchors(text: string): EntityAnchor[] {
  if (!text) return [];

  const anchors: EntityAnchor[] = [];
  const claimedSpans: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => claimedSpans.some(([cs, ce]) => s < ce && e > cs);

  // 1. Currencies
  for (const m of text.matchAll(CURRENCY_REGEX)) {
    const s = m.index ?? 0;
    const raw = m[0];
    const e = s + raw.length;
    if (overlaps(s, e)) continue;

    const [, g1, g2, g3, g4, g5, g6] = m;
    let curr: string;
    let val: number;
    if (g1) {
      curr = CURRENCY_SYMBOLS[g1] ?? g1;
      val = parseMagnitude(g2, g3);
    } else {
      const rawWord = (g6 ?? "").toLowerCase();
      curr = CURRENCY_WORDS[rawWord] ?? rawWord;
      val = parseMagnitude(g4, g5);
    }
    claimedSpans.push([s, e]);
    const trimmed = raw.trim();
    anchors.push({
      text: trimmed,
      category: "currency",
      normalizedValue: { currency: curr, amount: val },
      span: { start: s, end: e, text: trimmed },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  // 2. Percentages
  for (const m of text.matchAll(PERCENTAGE_REGEX)) {
    const s = m.index ?? 0;
    const raw = m[0];
    const e = s + raw.length;
    if (overlaps(s, e)) continue;

    const val = Number.parseFloat((m[1] ?? "0").replace(/,/g, ""));
    claimedSpans.push([s, e]);
    const trimmed = raw.trim();
    anchors.push({
      text: trimmed,
      category: "percentage",
      normalizedValue: val,
      span: { start: s, end: e, text: trimmed },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  // 3. Metrics & units
  for (const m of text.matchAll(METRIC_REGEX)) {
    const s = m.index ?? 0;
    const raw = m[0];
    const e = s + raw.length;
    if (overlaps(s, e)) continue;

    const val = Number.parseFloat((m[1] ?? "0").replace(/,/g, ""));
    const unit = (m[2] ?? "").toLowerCase();
    claimedSpans.push([s, e]);
    const trimmed = raw.trim();
    anchors.push({
      text: trimmed,
      category: "metric",
      normalizedValue: { value: val, unit },
      span: { start: s, end: e, text: trimmed },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  // 4. Dates
  for (const m of text.matchAll(DATE_REGEX)) {
    const s = m.index ?? 0;
    const raw = m[0];
    const e = s + raw.length;
    if (overlaps(s, e)) continue;

    claimedSpans.push([s, e]);
    const trimmed = raw.trim();
    anchors.push({
      text: trimmed,
      category: "date",
      normalizedValue: trimmed.toLowerCase(),
      span: { start: s, end: e, text: trimmed },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  // 5. Pure numbers
  for (const m of text.matchAll(PURE_NUMBER_REGEX)) {
    const s = m.index ?? 0;
    const raw = m[0];
    const e = s + raw.length;
    if (overlaps(s, e)) continue;

    const val = Number.parseFloat((m[1] ?? "").replace(/,/g, ""));
    if (Number.isNaN(val)) continue;
    claimedSpans.push([s, e]);
    const trimmed = raw.trim();
    anchors.push({
      text: trimmed,
      category: "number",
      normalizedValue: val,
      span: { start: s, end: e, text: trimmed },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  // 6. Proper nouns
  for (const m of text.matchAll(PROPER_NOUN_REGEX)) {
    const s = m.index ?? 0;
    const word = m[0].trim();
    const e = s + m[0].length;
    if (overlaps(s, e) || COMMON_STOPS.has(word)) continue;

    claimedSpans.push([s, e]);
    anchors.push({
      text: word,
      category: "proper_noun",
      normalizedValue: word.toLowerCase(),
      span: { start: s, end: e, text: word },
      isGrounded: false,
      sourceReference: null,
      sourceSpan: null,
    });
  }

  return anchors;
}

/**
 * Validates claim entities against source entities & raw text to catch numerical shifts and fabricated entities.
 */
export function verifyEntitiesAgainstSources(
  claimEntities: EntityAnchor[],
  sourceEntities: EntityAnchor[],
  rawSourcesText: string,
): { entities: EntityAnchor[]; violations: Violation[] } {
  const updated: EntityAnchor[] = [];
  const violations: Violation[] = [];

  const byCat = new Map<string, EntityAnchor[]>();
  for (const se of sourceEntities) {
    const list = byCat.get(se.category);
    if (list) list.push(se);
    else byCat.set(se.category, [se]);
  }

  const rawLower = rawSourcesText.toLowerCase();

  for (const ce of claimEntities) {
    if (rawLower.includes(ce.text.toLowerCase())) {
      ce.isGrounded = true;
      ce.sourceReference = ce.text;
      updated.push(ce);
      continue;
    }

    const candidates = byCat.get(ce.category) ?? [];
    const matching = candidates.find((se) => normalizedEqual(ce.normalizedValue, se.normalizedValue));

    if (matching) {
      ce.isGrounded = true;
      ce.sourceReference = matching.text;
      ce.sourceSpan = matching.span;
      updated.push(ce);
      continue;
    }

    if (ce.category === "percentage" || ce.category === "currency" || ce.category === "number" || ce.category === "metric") {
      let closestVal: string | null = null;
      if (candidates.length > 0) {
        const ceNum = numericValue(ce.normalizedValue);
        let bestSe = candidates[0];
        let bestDist = Math.abs(numericValue(bestSe.normalizedValue) - ceNum);
        for (const cand of candidates.slice(1)) {
          const dist = Math.abs(numericValue(cand.normalizedValue) - ceNum);
          if (dist < bestDist) {
            bestDist = dist;
            bestSe = cand;
          }
        }
        closestVal = bestSe.text;
      }

      let msg = `Numerical mismatch: response claims '${ce.text}'`;
      msg += closestVal ? `, but nearest source evidence indicates '${closestVal}'` : " with no numerical backing in sources.";

      violations.push({
        type: ViolationType.NUMERICAL_MISMATCH,
        severity: "critical",
        message: msg,
        offendingText: ce.text,
        claimSpan: ce.span,
        sourceReference: closestVal,
      });
      ce.isGrounded = false;
      updated.push(ce);
    } else if (ce.category === "proper_noun") {
      violations.push({
        type: ViolationType.ENTITY_INSERTION,
        severity: "high",
        message: `Entity insertion: '${ce.text}' does not appear in source documents.`,
        offendingText: ce.text,
        claimSpan: ce.span,
        sourceReference: null,
      });
      ce.isGrounded = false;
      updated.push(ce);
    } else {
      violations.push({
        type: ViolationType.UNSUPPORTED_CLAIM,
        severity: "medium",
        message: `Factual anchor '${ce.text}' is unverified in source documents.`,
        offendingText: ce.text,
        claimSpan: ce.span,
        sourceReference: null,
      });
      ce.isGrounded = false;
      updated.push(ce);
    }
  }

  return { entities: updated, violations };
}
