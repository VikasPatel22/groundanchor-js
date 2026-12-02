import { ContradictionDetectedError, GroundingViolationError } from "./exceptions.js";
import { VerificationReport } from "./types.js";
import { Verifier } from "./verifier.js";

export type GuardAction = "raise" | "sanitize" | "warn" | "return_report";

export interface GuardOptions<TArgs extends unknown[] = unknown[]> {
  threshold?: number;
  action?: GuardAction;
  /** Function to extract source documents from wrapped call args, or index/property name. Defaults to first arg or `arg.sources`. */
  getSources?: (...args: TArgs) => string | string[];
  fallbackResponse?: string;
  verifier?: Verifier;
  onWarn?: (report: VerificationReport) => void;
}

function resolveSources(args: unknown[], getSources?: (...args: never[]) => string | string[]): string | string[] {
  if (getSources) {
    return (getSources as (...a: unknown[]) => string | string[])(...args);
  }
  if (args.length > 0) {
    const first = args[0];
    if (typeof first === "string" || Array.isArray(first)) {
      return first as string | string[];
    }
    if (typeof first === "object" && first !== null) {
      const rec = first as Record<string, unknown>;
      for (const key of ["sources", "context", "docs", "documents"]) {
        if (typeof rec[key] === "string" || Array.isArray(rec[key])) {
          return rec[key] as string | string[];
        }
      }
    }
  }
  throw new Error("Could not locate source documents in arguments. Pass sources first, { sources }, or options.getSources.");
}

function handleReport(
  report: VerificationReport,
  action: GuardAction,
  threshold: number,
  fallbackResponse?: string,
  onWarn?: (report: VerificationReport) => void,
): string | [string, VerificationReport] {
  if (report.isGrounded) {
    return action === "return_report" ? [report.rawResponse, report] : report.rawResponse;
  }

  if (report.contradictions.length > 0 && action === "raise") {
    const top = report.contradictions[0];
    throw new ContradictionDetectedError(
      `Factual contradiction detected: ${top.message}`,
      top as unknown as Record<string, unknown>,
    );
  }

  if (action === "raise") {
    throw new GroundingViolationError(
      `Response grounding score ${report.groundingScore.toFixed(2)} failed threshold ${threshold.toFixed(2)}.`,
      report.groundingScore,
      threshold,
      report.violations,
    );
  }

  if (action === "sanitize") {
    const sanitized = report.sanitizedResponse();
    const out = !sanitized && fallbackResponse ? fallbackResponse : sanitized;
    return out;
  }

  if (action === "warn") {
    if (onWarn) {
      onWarn(report);
    } else {
      console.warn(
        `groundanchor: Response failed grounding check (score=${report.groundingScore.toFixed(2)}, violations=${report.violations.length})`,
      );
    }
    return report.rawResponse;
  }

  return [report.rawResponse, report];
}

/**
 * Functional guardrail wrapper for sync and async LLM generators.
 * Supports both `guard(fn, options)` and `guard(options)(fn)`.
 */
export function guard<TArgs extends unknown[]>(
  fn: (...args: TArgs) => string,
  options?: GuardOptions<TArgs> & { action?: "raise" | "sanitize" | "warn" },
): (...args: TArgs) => string;
export function guard<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<string>,
  options?: GuardOptions<TArgs> & { action?: "raise" | "sanitize" | "warn" },
): (...args: TArgs) => Promise<string>;
export function guard<TArgs extends unknown[]>(
  fn: (...args: TArgs) => string,
  options: GuardOptions<TArgs> & { action: "return_report" },
): (...args: TArgs) => [string, VerificationReport];
export function guard<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<string>,
  options: GuardOptions<TArgs> & { action: "return_report" },
): (...args: TArgs) => Promise<[string, VerificationReport]>;
export function guard<TArgs extends unknown[]>(
  options?: GuardOptions<TArgs>,
): <TRet extends string | Promise<string>>(
  fn: (...args: TArgs) => TRet,
) => (...args: TArgs) => unknown;
export function guard<TArgs extends unknown[]>(
  fnOrOptions: ((...args: TArgs) => string | Promise<string>) | GuardOptions<TArgs> = {},
  maybeOptions: GuardOptions<TArgs> = {},
) {
  const wrap = (fn: (...args: TArgs) => string | Promise<string>, opts: GuardOptions<TArgs>) => {
    const threshold = opts.threshold ?? 0.75;
    const action: GuardAction = opts.action ?? "raise";
    const engine = opts.verifier ?? new Verifier({ groundingThreshold: threshold });

    return function (this: unknown, ...args: TArgs): unknown {
      const sources = resolveSources(args, opts.getSources as ((...a: never[]) => string | string[]) | undefined);
      const out = fn.apply(this, args);

      if (out instanceof Promise) {
        return out.then((text) => {
          const report = engine.verify(sources, text);
          return handleReport(report, action, threshold, opts.fallbackResponse, opts.onWarn);
        });
      }
      const report = engine.verify(sources, out);
      return handleReport(report, action, threshold, opts.fallbackResponse, opts.onWarn);
    };
  };

  if (typeof fnOrOptions === "function") {
    return wrap(fnOrOptions, maybeOptions);
  }
  return (fn: (...args: TArgs) => string | Promise<string>) => wrap(fn, fnOrOptions);
}
