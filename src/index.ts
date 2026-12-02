import { Verifier } from "./verifier.js";
import { VerificationReport, VerifierOptions } from "./types.js";

export { AttributionIndex, computeBm25Score, computeLongestCommonSubsequence, contentTokens, STOPWORDS, tokenize } from "./attribution.js";
export type { AttributionMatch } from "./attribution.js";
export { extractEntityAnchors, verifyEntitiesAgainstSources } from "./entities.js";
export {
  ContradictionDetectedError,
  GroundAnchorError,
  GroundingViolationError,
  InputValidationError,
} from "./exceptions.js";
export { guard } from "./guard.js";
export type { GuardAction, GuardOptions } from "./guard.js";
export { AFFIRMATIVE_TOKENS, detectPolarityInversion, extractPolarityState, NEGATION_TOKENS } from "./polarity.js";
export { chunkSourceDocuments, extractSpans } from "./segmentation.js";
export type { SourceChunk } from "./segmentation.js";
export { RiskLevel, ViolationType } from "./types.js";
export type {
  Claim,
  EntityAnchor,
  EntityCategory,
  Span,
  VerificationReport,
  VerifierOptions,
  Violation,
  ViolationSeverity,
} from "./types.js";
export { Verifier } from "./verifier.js";

const defaultVerifier = new Verifier();

/**
 * Verifies an LLM response against source documents deterministically with zero API calls.
 */
export function verify(
  sources: string | string[],
  response: string,
  options: number | VerifierOptions = 0.75,
): VerificationReport {
  if (typeof options === "number") {
    if (options === 0.75) {
      return defaultVerifier.verify(sources, response);
    }
    return new Verifier({ groundingThreshold: options }).verify(sources, response);
  }
  return new Verifier(options).verify(sources, response);
}

/**
 * Returns true if the response passes grounding verification without contradictions.
 */
export function isGrounded(
  sources: string | string[],
  response: string,
  options: number | VerifierOptions = 0.75,
): boolean {
  return verify(sources, response, options).isGrounded;
}
