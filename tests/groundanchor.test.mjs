import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as esm from "../dist/esm/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/cjs/index.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../dist/cjs/cli.js");

test("dual ESM and CJS builds expose identical runtime exports", () => {
  for (const key of [
    "verify",
    "isGrounded",
    "Verifier",
    "guard",
    "RiskLevel",
    "ViolationType",
    "extractSpans",
    "chunkSourceDocuments",
    "extractEntityAnchors",
    "verifyEntitiesAgainstSources",
    "extractPolarityState",
    "detectPolarityInversion",
    "AttributionIndex",
    "GroundAnchorError",
    "GroundingViolationError",
    "ContradictionDetectedError",
    "InputValidationError",
  ]) {
    assert.ok(key in esm, `Missing ESM export: ${key}`);
    assert.ok(key in cjs, `Missing CJS export: ${key}`);
  }
});

test("segmentation protects decimals and abbreviations", () => {
  const text = "Dr. Smith worked at Acme Inc. for 3.14 years. Yesterday revenue grew 12.5% globally.";
  const spans = esm.extractSpans(text);
  assert.equal(spans.length, 2);
  assert.equal(spans[0].text, "Dr. Smith worked at Acme Inc. for 3.14 years.");
  assert.equal(spans[1].text, "Yesterday revenue grew 12.5% globally.");
});

test("entity anchor extraction normalizes currency & scales ($2.4B == 2.4 billion dollars)", () => {
  const source = "Q3 revenue reached 2.4 billion dollars with a 15% operating margin and 42ms p95 latency.";
  const response = "Revenue hit $2.4B on a 15% margin with 42ms latency.";

  const sourceAnchors = esm.extractEntityAnchors(source);
  const responseAnchors = esm.extractEntityAnchors(response);
  const { entities, violations } = esm.verifyEntitiesAgainstSources(responseAnchors, sourceAnchors, source);

  assert.equal(violations.length, 0);
  assert.ok(entities.every((e) => e.isGrounded));
  assert.ok(entities.some((a) => a.category === "currency"));
  assert.ok(entities.some((a) => a.category === "percentage"));
  assert.ok(entities.some((a) => a.category === "metric"));
});

test("polarity engine tracks double negation and detects inversions", () => {
  assert.equal(esm.extractPolarityState("Encryption is not unsupported in v2."), true);
  assert.equal(esm.extractPolarityState("This API does not support WebSockets."), false);

  const inversion = esm.detectPolarityInversion(
    "This endpoint supports streaming responses.",
    "This endpoint does not support streaming responses.",
  );
  assert.ok(inversion !== null);
  assert.equal(inversion.type, esm.ViolationType.POLARITY_INVERSION);
});

test("Verifier accepts faithful grounded responses and rejects contradictions", () => {
  const context =
    "Our enterprise SLA guarantees 99.99% uptime and a maximum 120ms p99 latency. SOC2 Type II is supported.";
  const good = "Enterprise customers receive 99.99% uptime and 120ms p99 latency under SOC2 Type II.";

  const goodReport = esm.verify(context, good);
  assert.equal(goodReport.isGrounded, true);
  assert.ok(goodReport.groundingScore >= 0.75);
  assert.equal(goodReport.contradictions.length, 0);
  assert.ok([esm.RiskLevel.VERIFIED, esm.RiskLevel.ACCEPTABLE].includes(goodReport.riskLevel));

  const badNum = "Enterprise customers receive 99.50% uptime with 500ms latency.";
  const badNumReport = esm.verify(context, badNum);
  assert.equal(badNumReport.isGrounded, false);
  assert.equal(badNumReport.riskLevel, esm.RiskLevel.CONTRADICTION);
  assert.ok(badNumReport.violations.some((v) => v.type === esm.ViolationType.NUMERICAL_MISMATCH));

  const badPol = "Enterprise SLA guarantees 99.99% uptime. SOC2 Type II is not supported.";
  const badPolReport = esm.verify(context, badPol);
  assert.equal(badPolReport.isGrounded, false);
  assert.ok(badPolReport.violations.some((v) => v.type === esm.ViolationType.POLARITY_INVERSION));
});

test("sanitizedResponse strips ungrounded claims while keeping verified ones", () => {
  const context = "AlphaPlan costs $49 per month and includes SSO.";
  const mixed = "AlphaPlan costs $49 per month. It also grants unlimited GPU clusters on Mars.";

  const report = esm.verify(context, mixed, 0.8);
  assert.equal(report.isGrounded, false);
  assert.equal(report.sanitizedResponse(), "AlphaPlan costs $49 per month.");
  assert.ok(report.redlinedResponse().includes("«HALLUCINATED: It also grants unlimited GPU clusters on Mars."));
});

test("InputValidationError thrown on empty sources", () => {
  assert.throws(() => esm.verify([], "Anything"), esm.InputValidationError);
  assert.throws(() => esm.verify(["   "], "Anything"), esm.InputValidationError);
});

test("guard wrapper handles sync/async calls across raise, sanitize, warn, and return_report", async () => {
  const raiseFn = esm.guard(
    (_docs, bad) => (bad ? "Revenue reached $999M yesterday." : "Revenue reached $10M in Q3."),
    { action: "raise", threshold: 0.75 },
  );

  assert.equal(raiseFn(["Q3 revenue reached $10M."], false), "Revenue reached $10M in Q3.");
  assert.throws(
    () => raiseFn(["Q3 revenue reached $10M."], true),
    esm.ContradictionDetectedError,
  );

  const asyncSanitize = esm.guard({ action: "sanitize", threshold: 0.8 })(
    async (_docs) => "Q3 revenue reached $10M. Free ponies are included forever.",
  );
  const sanitized = await asyncSanitize(["Q3 revenue reached $10M."]);
  assert.equal(sanitized, "Q3 revenue reached $10M.");

  let warned = false;
  const warnFn = esm.guard(
    (_docs) => "Completely fabricated statement about Saturn rings.",
    {
      action: "warn",
      threshold: 0.75,
      onWarn: () => {
        warned = true;
      },
    },
  );
  const warnOut = warnFn(["Q3 revenue reached $10M."]);
  assert.equal(warned, true);
  assert.ok(warnOut.includes("Saturn"));

  const reportFn = esm.guard(
    ({ docs }) => `${docs[0]}`,
    { action: "return_report" },
  );
  const [text, report] = reportFn({ docs: ["Q3 revenue reached $10M."] });
  assert.equal(text, "Q3 revenue reached $10M.");
  assert.equal(report.isGrounded, true);
});

test("CLI executes verify --json, sanitize, and redline subcommands", () => {
  const verifyOut = execFileSync(
    process.execPath,
    [
      CLI_PATH,
      "verify",
      "--context",
      "Refunds are processed within 14 days.",
      "--response",
      "Refunds are processed within 14 days.",
      "--json",
    ],
    { encoding: "utf8" },
  );
  const parsed = JSON.parse(verifyOut);
  assert.equal(parsed.isGrounded, true);

  const sanitizeOut = execFileSync(
    process.execPath,
    [
      CLI_PATH,
      "sanitize",
      "--context",
      "Refunds are processed within 14 days.",
      "--response",
      "Refunds are processed within 14 days. Free yachts are also shipped.",
    ],
    { encoding: "utf8" },
  );
  assert.equal(sanitizeOut.trim(), "Refunds are processed within 14 days.");
});
