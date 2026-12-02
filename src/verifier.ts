import { AttributionIndex } from "./attribution.js";
import { extractEntityAnchors, verifyEntitiesAgainstSources } from "./entities.js";
import { InputValidationError } from "./exceptions.js";
import { detectPolarityInversion } from "./polarity.js";
import { chunkSourceDocuments, extractSpans } from "./segmentation.js";
import {
  buildVerificationReport,
  Claim,
  RiskLevel,
  VerificationReport,
  VerifierOptions,
  Violation,
  ViolationType,
} from "./types.js";

/**
 * Deterministic factual grounding and hallucination detection engine.
 * Verifies LLM responses against source documents with zero external API calls.
 */
export class Verifier {
  readonly groundingThreshold: number;
  readonly minClaimAttribution: number;
  readonly requireNumericalIntegrity: boolean;
  readonly checkPolarity: boolean;

  constructor(options: VerifierOptions = {}) {
    const threshold = options.groundingThreshold ?? 0.75;
    const minAttr = options.minClaimAttribution ?? 0.45;

    if (threshold < 0 || threshold > 1) {
      throw new InputValidationError("groundingThreshold must be between 0.0 and 1.0");
    }
    if (minAttr < 0 || minAttr > 1) {
      throw new InputValidationError("minClaimAttribution must be between 0.0 and 1.0");
    }

    this.groundingThreshold = threshold;
    this.minClaimAttribution = minAttr;
    this.requireNumericalIntegrity = options.requireNumericalIntegrity ?? true;
    this.checkPolarity = options.checkPolarity ?? true;
  }

  verify(sources: string | string[], response: string): VerificationReport {
    const startMs = performance.now();

    const docList =
      typeof sources === "string"
        ? sources.trim()
          ? [sources]
          : []
        : sources.filter((s) => typeof s === "string" && s.trim().length > 0);

    if (docList.length === 0) {
      throw new InputValidationError("At least one non-empty source document must be provided for verification.");
    }

    if (!response || !response.trim()) {
      return buildVerificationReport({
        isGrounded: false,
        groundingScore: 0.0,
        fidelityScore: 0.0,
        coverageScore: 0.0,
        riskLevel: RiskLevel.UNGROUNDED,
        totalClaims: 0,
        supportedClaimsCount: 0,
        claims: [],
        violations: [],
        contradictions: [],
        latencyMs: performance.now() - startMs,
        rawResponse: response ?? "",
      });
    }

    const combinedSource = docList.join("\n\n");
    const sourceChunks = chunkSourceDocuments(docList);
    const attrIndex = new AttributionIndex(sourceChunks);
    const sourceEntities = extractEntityAnchors(combinedSource);
    const claimSpans = extractSpans(response);

    const claims: Claim[] = [];
    const allViolations: Violation[] = [];
    const contradictions: Violation[] = [];

    let supportedCount = 0;
    let totalAttrSum = 0.0;
    let totalEntityCount = 0;
    let groundedEntityCount = 0;

    for (let idx = 0; idx < claimSpans.length; idx++) {
      const span = claimSpans[idx];
      const claimId = `c_${idx + 1}`;
      const claimText = span.text;

      const attr = attrIndex.attributeClaim(claimText);
      totalAttrSum += attr.score;

      const cEntities = extractEntityAnchors(claimText);
      const { entities: vEntities, violations: entityViolations } = verifyEntitiesAgainstSources(
        cEntities,
        sourceEntities,
        combinedSource,
      );

      const claimViolations: Violation[] = [...entityViolations];

      if (this.checkPolarity && attr.bestSourceSpan) {
        const polViolation = detectPolarityInversion(claimText, attr.bestSourceSpan.text, attr.score);
        if (polViolation) {
          claimViolations.push(polViolation);
        }
      }

      const hasCritical = claimViolations.some((v) => v.severity === "critical");
      const isSupported = attr.score >= this.minClaimAttribution && !hasCritical;

      if (!isSupported && claimViolations.length === 0) {
        claimViolations.push({
          type: ViolationType.UNSUPPORTED_CLAIM,
          severity: attr.score < 0.25 ? "high" : "medium",
          message: `Claim lacks sufficient supporting evidence in sources (attribution: ${attr.score.toFixed(2)}).`,
          offendingText: claimText,
          claimSpan: span,
          sourceReference: null,
        });
      }

      if (isSupported) supportedCount++;

      for (const v of claimViolations) {
        allViolations.push(v);
        if (v.severity === "critical") {
          contradictions.push(v);
        }
      }

      totalEntityCount += vEntities.length;
      groundedEntityCount += vEntities.filter((e) => e.isGrounded).length;

      claims.push({
        id: claimId,
        text: claimText,
        span,
        entities: vEntities,
        attributionScore: attr.score,
        bestSourceIdx: attr.bestSourceIdx,
        bestSourceSpan: attr.bestSourceSpan,
        violations: claimViolations,
        isSupported,
      });
    }

    const totalClaims = claimSpans.length;
    const coverageScore = totalClaims > 0 ? supportedCount / totalClaims : 0.0;
    const fidelityScore = totalEntityCount > 0 ? groundedEntityCount / totalEntityCount : 1.0;
    const avgAttribution = totalClaims > 0 ? totalAttrSum / totalClaims : 0.0;

    const rawComposite = 0.4 * avgAttribution + 0.35 * coverageScore + 0.25 * fidelityScore;

    let finalScore: number;
    let riskLevel: RiskLevel;

    if (contradictions.length > 0) {
      const penalty = contradictions.length * 0.35;
      finalScore = Math.max(0.0, rawComposite - penalty);
      riskLevel = RiskLevel.CONTRADICTION;
    } else {
      finalScore = Math.min(Math.max(rawComposite, 0.0), 1.0);
      if (finalScore >= 0.9 && allViolations.length === 0) {
        riskLevel = RiskLevel.VERIFIED;
      } else if (finalScore >= 0.75) {
        riskLevel = RiskLevel.ACCEPTABLE;
      } else if (finalScore >= 0.5) {
        riskLevel = RiskLevel.SUSPICIOUS;
      } else {
        riskLevel = RiskLevel.UNGROUNDED;
      }
    }

    const isPassed = finalScore >= this.groundingThreshold && contradictions.length === 0;

    return buildVerificationReport({
      isGrounded: isPassed,
      groundingScore: finalScore,
      fidelityScore,
      coverageScore,
      riskLevel,
      totalClaims,
      supportedClaimsCount: supportedCount,
      claims,
      violations: allViolations,
      contradictions,
      latencyMs: performance.now() - startMs,
      rawResponse: response,
    });
  }

  isGrounded(sources: string | string[], response: string): boolean {
    return this.verify(sources, response).isGrounded;
  }
}
