import type { PrunedNode, VerifyReport } from "@figslice/protocol";
import type { TokenTable } from "@figslice/pruner";

export type FigSliceOptions = { port?: number; token?: string };

export type ExtractOptions = {
  outDir: string;
  scale?: 1 | 2;
  includeAssets?: boolean;
  tokenTables?: TokenTable[];
};

export type ExtractResult = {
  specPath: string;
  refPath: string;
  assetPaths: string[];
  root: PrunedNode;
  /** Nodes whose getCSSAsync() threw; their CSS is empty and fidelity is reduced. */
  cssFailures: number;
};

export type VerifyArtifacts = {
  refPng: string;
  implPng: string;
  heatmapPng: string;
  cropPairs: string[];
};

export type VerifyOptions = {
  specDir: string;
  url?: string;
  html?: string;
  selector?: string;
  threshold?: number;
  tokenTables?: TokenTable[];
  artifacts: VerifyArtifacts;
};

export type VerifyResult = {
  report: VerifyReport;
  heatmap: Buffer;
  crops: Buffer[];
  implPng: Buffer;
};

export type { TokenTable };
