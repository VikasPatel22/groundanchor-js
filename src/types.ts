/** Factual risk categorization based on grounding score and violation severity. */
export enum RiskLevel {
  VERIFIED = "verified",
  ACCEPTABLE = "acceptable",
  SUSPICIOUS = "suspicious",
  UNGROUNDED = "ungrounded",
  CONTRADICTION = "contradiction",
}

/** Categorization of factual and semantic integrity violations. */
export enum ViolationType {
  NUMERICAL_MISMATCH = "numerical_mismatch",
  ENTITY_INSERTION = "entity_insertion",
  POLARITY_INVERSION = "polarity_inversion",
  UNSUPPORTED_CLAIM = "unsupported_claim",
  HALLUCINATED_SPEC = "hallucinated_spec",
}

export type ViolationSeverity = "low" | "medium" | "high" | "critical";
export type EntityCategory = "number" | "percentage" | "currency" | "date" | "proper_noun" | "metric";

/** Character offsets within an original text document or claim. */
export interface Span {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** A factual anchor (number, entity, date, currency, metric) extracted from text. */
export interface EntityAnchor {
  text: string;
  category: EntityCategory;
  normalizedValue: unknown;
  span: Span;
  isGrounded: boolean;
  sourceReference: string | null;
  sourceSpan: Span | null;
}

/** A specific detected violation of factual grounding. */
export interface Violation {
  type: ViolationType;
  severity: ViolationSeverity;
  message: string;
  offendingText: string;
  claimSpan: Span | null;
  sourceReference: string | null;
}

/** An individual atomic factual claim or proposition parsed from response. */
export interface Claim {
  id: string;
  text: string;
  span: Span;
  entities: EntityAnchor[];
  attributionScore: number;
  bestSourceIdx: number | null;
  bestSourceSpan: Span | null;
  violations: Violation[];
  isSupported: boolean;
}

export interface VerifierOptions {
  groundingThreshold?: number;
  minClaimAttribution?: number;
  requireNumericalIntegrity?: boolean;
  checkPolarity?: boolean;
}

/** Comprehensive factual grounding and hallucination audit report. */
export interface VerificationReport {
  isGrounded: boolean;
  groundingScore: number;
  fidelityScore: number;
  coverageScore: number;
  riskLevel: RiskLevel;
  totalClaims: number;
  supportedClaimsCount: number;
  claims: Claim[];
  violations: Violation[];
  contradictions: Violation[];
  latencyMs: number;
  rawResponse: string;
  toJSON(): Record<string, unknown>;
  toStringJSON(indent?: number): string;
  sanitizedResponse(): string;
  redlinedResponse(tagOpen?: string, tagClose?: string): string;
}

export function buildVerificationReport(
  fields: Omit<VerificationReport, "toJSON" | "toStringJSON" | "sanitizedResponse" | "redlinedResponse">,
): VerificationReport {
  const report: VerificationReport = {
    ...fields,
    toJSON() {
      return {
        isGrounded: this.isGrounded,
        groundingScore: Number(this.groundingScore.toFixed(4)),
        fidelityScore: Number(this.fidelityScore.toFixed(4)),
        coverageScore: Number(this.coverageScore.toFixed(4)),
        riskLevel: this.riskLevel,
        totalClaims: this.totalClaims,
        supportedClaimsCount: this.supportedClaimsCount,
        latencyMs: Number(this.latencyMs.toFixed(2)),
        contradictions: this.contradictions,
        violations: this.violations,
        claims: this.claims.map((c) => ({
          ...c,
          attributionScore: Number(c.attributionScore.toFixed(4)),
        })),
      };
    },
    toStringJSON(indent = 2) {
      return JSON.stringify(this.toJSON(), null, indent);
    },
    sanitizedResponse() {
      if (this.claims.length === 0) {
        return this.rawResponse;
      }
      const valid = this.claims
        .filter((claim) => claim.isSupported && !claim.violations.some((v) => v.severity === "critical"))
        .map((claim) => claim.text);
      return valid.join(" ").trim();
    },
    redlinedResponse(tagOpen = "«HALLUCINATED: ", tagClose = "»") {
      if (this.claims.length === 0) {
        return this.rawResponse;
      }
      const pieces: string[] = [];
      for (const claim of this.claims) {
        if (claim.isSupported && claim.violations.length === 0) {
          pieces.push(claim.text);
        } else {
          const uniq = Array.from(new Set(claim.violations.map((v) => v.message)));
          const reasons = uniq.join(", ") || "unsupported claim";
          pieces.push(`${tagOpen}${claim.text} [${reasons}]${tagClose}`);
        }
      }
      return pieces.join(" ").trim();
    },
  };
  return report;
}
