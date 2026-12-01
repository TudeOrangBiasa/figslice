import { z } from "zod";

export const driftVerdictSchema = z.enum(["PASS", "DRIFT", "HARDCODED", "VARIANT", "MISSING"]);
export type DriftVerdict = z.infer<typeof driftVerdictSchema>;

export const nodeRoleSchema = z.enum(["container", "text", "image", "svg", "shape", "component"]);
export type NodeRole = z.infer<typeof nodeRoleSchema>;

const boxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative()
});

export const layoutModeSchema = z.enum(["NONE", "HORIZONTAL", "VERTICAL", "GRID"]);
export type LayoutMode = z.infer<typeof layoutModeSchema>;

const layoutSchema = z.object({
  mode: layoutModeSchema,
  gap: z.number().optional(),
  padding: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  alignItems: z.string().optional(),
  justifyContent: z.string().optional()
});

export type PrunedNode = {
  id: string;
  name: string;
  role: NodeRole;
  box: { x: number; y: number; width: number; height: number };
  layout: {
    mode: LayoutMode;
    gap?: number;
    padding?: [number, number, number, number];
    alignItems?: string;
    justifyContent?: string;
  };
  css: Record<string, string>;
  tokens: Record<string, string>;
  text?: string;
  assetPath?: string;
  children?: PrunedNode[];
};

export const prunedNodeSchema: z.ZodType<PrunedNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    role: nodeRoleSchema,
    box: boxSchema,
    layout: layoutSchema,
    css: z.record(z.string()),
    tokens: z.record(z.string()),
    text: z.string().optional(),
    assetPath: z.string().optional(),
    children: z.array(prunedNodeSchema).optional()
  })
);

export const sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<"Sha256">();
export type Sha256 = z.infer<typeof sha256Schema>;

export const assetRefSchema = z.object({
  hash: sha256Schema,
  path: z.string().min(1),
  type: z.enum(["svg", "png", "webp"])
});
export type AssetRef = z.infer<typeof assetRefSchema>;

export const prunedDesignSpecSchema = z.object({
  schemaVersion: z.literal("1.0"),
  extractedAt: z.string().datetime({ offset: true }),
  frameName: z.string().min(1),
  scale: z.union([z.literal(1), z.literal(2)]),
  viewport: z.object({
    width: z.number().positive(),
    height: z.number().positive()
  }),
  assets: z.array(assetRefSchema),
  root: prunedNodeSchema
});
export type PrunedDesignSpec = z.infer<typeof prunedDesignSpecSchema>;
