import fs from "node:fs";
import path from "node:path";
import { Verifier } from "./verifier.js";

function loadText(pathOrLiteral: string): string {
  try {
    const resolved = path.resolve(pathOrLiteral);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return fs.readFileSync(resolved, "utf8");
    }
  } catch {
    // treat as literal text
  }
  return pathOrLiteral;
}

export function main(argv: string[] = process.argv.slice(2)): number {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(
      "Usage:\n" +
        "  groundanchor verify   --context <file|text> --response <file|text> [--threshold 0.75] [--json]\n" +
        "  groundanchor sanitize --context <file|text> --response <file|text>\n" +
        "  groundanchor redline  --context <file|text> --response <file|text>",
    );
    return argv.length === 0 ? 1 : 0;
  }

  const command = argv[0];
  let contextRaw = "";
  let responseRaw = "";
  let threshold = 0.75;
  let jsonOut = false;

  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if ((a === "--context" || a === "-c") && argv[i + 1] !== undefined) {
      contextRaw = argv[++i];
    } else if ((a === "--response" || a === "-r") && argv[i + 1] !== undefined) {
      responseRaw = argv[++i];
    } else if ((a === "--threshold" || a === "-t") && argv[i + 1] !== undefined) {
      threshold = Number(argv[++i]);
    } else if (a === "--json") {
      jsonOut = true;
    }
  }

  if (!contextRaw || !responseRaw) {
    console.error("Error: Both --context (-c) and --response (-r) are required.");
    return 1;
  }

  const context = loadText(contextRaw);
  const response = loadText(responseRaw);

  if (command === "verify") {
    const engine = new Verifier({ groundingThreshold: threshold });
    const report = engine.verify(context, response);
    if (jsonOut) {
      console.log(report.toStringJSON());
    } else {
      const bar = "=".repeat(60);
      console.log(bar);
      console.log(`groundanchor Verification Audit: ${report.isGrounded ? "PASS" : "FAIL"}`);
      console.log(bar);
      console.log(`Grounding Score:     ${report.groundingScore.toFixed(2)} (Threshold: ${threshold.toFixed(2)})`);
      console.log(`Fidelity Score:      ${report.fidelityScore.toFixed(2)}`);
      console.log(`Coverage Score:      ${report.coverageScore.toFixed(2)}`);
      console.log(`Risk Level:          ${report.riskLevel.toUpperCase()}`);
      console.log(`Latency:             ${report.latencyMs.toFixed(2)} ms`);
      console.log(`Supported Claims:    ${report.supportedClaimsCount} / ${report.totalClaims}`);
      if (report.contradictions.length > 0) {
        console.log("\n[!] CRITICAL CONTRADICTIONS:");
        for (const c of report.contradictions) console.log(`  - ${c.message}`);
      }
      if (report.violations.length > 0) {
        console.log(`\n[!] VIOLATIONS (${report.violations.length} detected):`);
        for (const v of report.violations) console.log(`  - [${v.severity.toUpperCase()}] ${v.message}`);
      }
      console.log(bar);
    }
    return report.isGrounded ? 0 : 1;
  }

  if (command === "sanitize") {
    const report = new Verifier().verify(context, response);
    console.log(report.sanitizedResponse());
    return 0;
  }

  if (command === "redline") {
    const report = new Verifier().verify(context, response);
    console.log(report.redlinedResponse());
    return 0;
  }

  console.error(`Error: Unknown command '${command}'`);
  return 1;
}

if (typeof require !== "undefined" && require.main === module) {
  process.exitCode = main();
}
