/** Base error for all groundanchor errors. */
export class GroundAnchorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when response verification falls below required grounding threshold. */
export class GroundingViolationError extends GroundAnchorError {
  readonly score: number;
  readonly threshold: number;
  readonly violations: unknown[];

  constructor(message: string, score: number, threshold: number, violations: unknown[] = []) {
    super(message);
    this.score = score;
    this.threshold = threshold;
    this.violations = violations;
  }
}

/** Raised when a direct factual or numerical contradiction is discovered against sources. */
export class ContradictionDetectedError extends GroundAnchorError {
  readonly contradictionDetails: Record<string, unknown>;

  constructor(message: string, contradictionDetails: Record<string, unknown> = {}) {
    super(message);
    this.contradictionDetails = contradictionDetails;
  }
}

/** Raised when input documents or response parameters are malformed or empty. */
export class InputValidationError extends GroundAnchorError {}
