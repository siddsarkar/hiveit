import type { BlastRadiusResult } from "./blast-radius/check.ts";
import type { Finding } from "./migrations/lint.ts";

/**
 * Output for two readers: a person in a terminal, and GitHub Actions, which
 * turns `::error` lines into annotations on the exact file and line.
 */

export interface Reporter {
  readonly annotations: boolean;
}

function annotation(
  kind: "error" | "notice",
  file: string,
  line: number | undefined,
  title: string,
  message: string,
): string {
  const location = line === undefined ? `file=${file}` : `file=${file},line=${line}`;
  return `::${kind} ${location},title=${title}::${message}`;
}

export function formatFindings(
  findings: readonly Finding[],
  dir: string,
  reporter: Reporter,
): string[] {
  const lines: string[] = [];
  for (const finding of findings) {
    const file = `${dir}/${finding.file}`;
    const where = finding.line === undefined ? file : `${file}:${finding.line}`;
    lines.push(`  ${where}  [${finding.rule}] ${finding.message}`);
    if (reporter.annotations) {
      lines.push(
        annotation("error", file, finding.line, `migration ${finding.rule}`, finding.message),
      );
    }
  }
  return lines;
}

export function formatBlastRadius(result: BlastRadiusResult, reporter: Reporter): string[] {
  const lines: string[] = [];
  const mode = result.enforced ? "enforced (agent PR)" : "report only (human PR)";
  lines.push(`blast radius: ${result.files} files, ${result.lines} lines changed; ${mode}`);
  for (const touch of result.protectedTouches) {
    const note = `${touch.path} is protected (${touch.glob}): ${touch.reason}`;
    lines.push(`  ${result.protectedAllowed ? "allowed" : "protected"}: ${note}`);
    if (reporter.annotations) {
      const binding = result.enforced && !result.protectedAllowed;
      lines.push(
        annotation(
          binding ? "error" : "notice",
          touch.path,
          undefined,
          "protected path",
          touch.reason,
        ),
      );
    }
  }
  for (const violation of result.violations) {
    lines.push(`  ${result.enforced ? "violation" : "would violate"}: ${violation.message}`);
  }
  lines.push(`verdict: ${result.verdict}`);
  return lines;
}
