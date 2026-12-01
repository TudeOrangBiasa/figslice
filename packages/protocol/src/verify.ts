import { z } from "zod";
import { driftVerdictSchema } from "./spec.js";

export const styleDriftItemSchema = z.object({
  nodeName: z.string().min(1),
  selector: z.string().min(1),
  property: z.string().min(1),
  expected: z.string(),
  actual: z.string(),
  expectedToken: z.string().optional(),
  actualToken: z.string().optional(),
  deltaE: z.number().nonnegative().optional(),
  severity: z.enum(["high", "medium", "low"]),
  verdict: driftVerdictSchema
});
export type StyleDriftItem = z.infer<typeof styleDriftItemSchema>;

const reportMetricsSchema = z.object({
  ssim: z.number().min(0).max(1),
  pixelDiffRatio: z.number().min(0).max(1),
  colorDeltaEAvg: z.number().nonnegative(),
  highSeverityDrifts: z.number().int().nonnegative()
});

const reportArtifactsSchema = z.object({
  refPng: z.string().min(1),
  implPng: z.string().min(1),
  heatmapPng: z.string().min(1),
  cropPairs: z.array(z.string().min(1)).max(5)
});

export const verifyReportSchema = z
  .object({
    status: z.enum(["DONE", "ACTION_REQUIRED"]),
    dfs: z.number().min(0).max(100),
    metrics: reportMetricsSchema,
    strategy: z.enum(["FULL_REWRITE", "SURGICAL_PATCH", "NONE"]),
    artifacts: reportArtifactsSchema,
    drifts: z.array(styleDriftItemSchema).max(25)
  })
  .refine((r) => (r.status === "DONE") === (r.strategy === "NONE"), {
    message: "status DONE must pair with strategy NONE and ACTION_REQUIRED with a patch strategy"
  })
  .refine((r) => r.dfs >= 70 || r.strategy === "FULL_REWRITE", {
    message: "dfs below 70 must use strategy FULL_REWRITE"
  });
export type VerifyReport = z.infer<typeof verifyReportSchema>;
