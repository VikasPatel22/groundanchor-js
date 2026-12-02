# groundanchor

[![Version](https://img.shields.io/badge/version-v0.1.0-3178C6.svg)](https://github.com/VikasPatel22/groundanchor-js)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#)

Deterministic, sub-millisecond factual grounding and hallucination verification engine for TypeScript & JavaScript AI agents and RAG pipelines.

**Zero runtime dependencies. Zero LLM judge calls. Dual ESM + CommonJS.**

`groundanchor` audits generated responses against retrieved source documents using atomic claim segmentation, numerical/currency/metric/date entity verification, linguistic polarity inversion detection, and BM25 + Longest Common Subsequence attribution scoring.

---

## Installation

```bash
# Install directly from GitHub (auto-compiles ESM + CJS)
npm install github:VikasPatel22/groundanchor-js

# Or clone to inspect, customize, and run tests
git clone https://github.com/VikasPatel22/groundanchor-js.git
cd groundanchor-js && npm install && npm test
```

---

## Quick Start

### Verify a RAG Response

```ts
import { verify } from "groundanchor";

const context = [
  "Q3 revenue reached 2.4 billion dollars with a 15% operating margin.",
  "SOC2 Type II compliance is active in all US regions.",
];

const response =
  "Revenue hit $2.4B with a 15% margin. Unlimited Mars hosting is free.";

const report = verify(context, response);

console.log(report.isGrounded);         // false
console.log(report.groundingScore);     // weighted composite 0..1
console.log(report.riskLevel);          // "contradiction" | "ungrounded" | "suspicious" | "acceptable" | "verified"
console.log(report.violations);         // detected entity insertions, numerical mismatches, polarity flips
console.log(report.sanitizedResponse()); // "Revenue hit $2.4B with a 15% margin."
console.log(report.redlinedResponse());  // marks ungrounded spans inline
```

### Functional Guardrail (`guard`)

Wrap sync or async LLM calls directly with `"raise"`, `"sanitize"`, `"warn"`, or `"return_report"`:

```ts
import { guard } from "groundanchor";

const safeAnswer = guard(
  async (_sources: string[], draft: string) => draft,
  { action: "sanitize", threshold: 0.75 },
);

const clean = await safeAnswer(
  ["Refunds are issued within 14 days."],
  "Refunds are issued within 14 days. Free upgrades are included forever.",
);
// => "Refunds are issued within 14 days."
```

Curried form is also supported (`guard(options)(fn)`):

```ts
const strictAnswer = guard({ action: "raise", threshold: 0.8 })(
  (sources: string[], draft: string) => draft,
);
```

### Custom Verifier Configuration

```ts
import { Verifier } from "groundanchor";

const verifier = new Verifier({
  groundingThreshold: 0.75,
  minClaimAttribution: 0.25,
  requireNumericalIntegrity: true,
  checkPolarity: true,
});

const report = verifier.verify(sources, response);
```

---

## CLI

```bash
npx groundanchor verify --context docs.txt --response answer.txt --threshold 0.75 --json
npx groundanchor sanitize --context docs.txt --response answer.txt
npx groundanchor redline --context docs.txt --response answer.txt
```

`--context` and `--response` accept either file paths or inline literal strings.

---

## How It Works

1. **Abbreviation-safe Span Segmentation (`extractSpans`)** splits responses cleanly while protecting decimals (`3.14`), currency (`$2.4B`), and abbreviations (`Dr.`, `Inc.`, `v2.1`).
2. **Entity Anchor Extraction & Normalization (`extractEntityAnchors`)** extracts numbers, percentages, currencies (`$2.4B` == `2.4 billion dollars`), latency/throughput metrics (`42ms`), dates, and proper nouns, then cross-checks them against sources.
3. **Polarity Inversion Detection (`detectPolarityInversion`)** catches affirmative/negative flips (`"is supported"` vs. `"is not supported"`) including double negations.
4. **BM25 + LCS Attribution (`AttributionIndex`)** scores lexical fidelity and source span coverage without calling external APIs.
5. **Composite Report (`VerificationReport`)** outputs `groundingScore`, `fidelityScore`, `coverageScore`, claim-level `violations`, `sanitizedResponse()`, and `redlinedResponse()`.

---

## License

MIT — [Vikas Patel](https://github.com/VikasPatel22/groundanchor-js)
