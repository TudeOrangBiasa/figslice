export const DEFAULT_THRESHOLD = 96;

export type ScoreInput = {
  ssim: number;
  pixelDiffRatio: number;
  stylePassRate: number;
  avgDeltaE: number;
  highSeverityDrifts: number;
  threshold?: number;
};

export type ScoreOutput = {
  dfs: number;
  status: "DONE" | "ACTION_REQUIRED";
  strategy: "FULL_REWRITE" | "SURGICAL_PATCH" | "NONE";
};

/**
 * Composite Design Fidelity Score (FR-15): SSIM 40 percent, pixelmatch
 * inverse 25 percent, computed-style pass rate 25 percent, color 10 percent.
 * Color maps average deltaE linearly: 0 maps to 100, 4 and above maps to 0.
 */
export function score(input: ScoreInput): ScoreOutput {
  const threshold = input.threshold ?? DEFAULT_THRESHOLD;
  const ssimScore = input.ssim * 100;
  const pixelScore = (1 - input.pixelDiffRatio) * 100;
  const styleScore = input.stylePassRate * 100;
  const colorScore = Math.max(0, 100 - input.avgDeltaE * 25);
  const dfs = Math.round(0.4 * ssimScore + 0.25 * pixelScore + 0.25 * styleScore + 0.1 * colorScore);
  if (dfs < 70) return { dfs, status: "ACTION_REQUIRED", strategy: "FULL_REWRITE" };
  if (dfs >= threshold && input.highSeverityDrifts === 0) {
    return { dfs, status: "DONE", strategy: "NONE" };
  }
  return { dfs, status: "ACTION_REQUIRED", strategy: "SURGICAL_PATCH" };
}
