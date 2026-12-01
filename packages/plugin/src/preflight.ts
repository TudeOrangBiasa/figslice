/** Minimal structural view of a Figma node for pre-flight analysis. */
export type AuditNode = {
  id: string;
  name: string;
  type: string;
  layoutMode?: string;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  children?: readonly AuditNode[];
};

export type PreflightRule = "NO_AUTO_LAYOUT" | "GENERIC_NAME" | "OVERLAPPING_SIBLINGS";

export type PreflightIssue = {
  nodeId: string;
  nodeName: string;
  rule: PreflightRule;
  suggestion: string;
};

const CONTAINER_TYPES: ReadonlySet<string> = new Set([
  "FRAME",
  "GROUP",
  "COMPONENT",
  "COMPONENT_SET",
  "INSTANCE"
]);

const GENERIC_NAME_RE = /^(Frame|Rectangle|Ellipse|Group|Vector|Text|Component|Instance)\s*\d+$/;

const ROW_TOLERANCE_PX = 4;

type Box = { x: number; y: number; width: number; height: number };

function boxed(node: AuditNode): (AuditNode & { absoluteBoundingBox: Box }) | undefined {
  if (node.absoluteBoundingBox === undefined || node.absoluteBoundingBox === null) return undefined;
  return { ...node, absoluteBoundingBox: node.absoluteBoundingBox };
}

function boxesOverlap(a: Box, b: Box): boolean {
  const interX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const interY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (interX <= 0 || interY <= 0) return false;
  const covers =
    (a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height) ||
    (b.x <= a.x && b.y <= a.y && b.x + b.width >= a.x + a.width && b.y + b.height >= a.y + a.height);
  return !covers;
}

function aligned(values: number[]): boolean {
  const first = values[0];
  if (first === undefined) return false;
  return values.every((v) => Math.abs(v - first) <= ROW_TOLERANCE_PX);
}

/** Audit a selection for Auto Layout health. Pure: runs on mocks and real nodes alike. */
export function auditPreflight(selection: readonly AuditNode[]): { clean: boolean; issues: PreflightIssue[] } {
  const issues: PreflightIssue[] = [];
  const walk = (nodes: readonly AuditNode[]) => {
    for (const node of nodes) {
      if (GENERIC_NAME_RE.test(node.name)) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          rule: "GENERIC_NAME",
          suggestion: `Rename "${node.name}" to a semantic layer name.`
        });
      }
      const kids = node.children ?? [];
      if (CONTAINER_TYPES.has(node.type) && kids.length >= 2 && node.layoutMode !== "HORIZONTAL" && node.layoutMode !== "VERTICAL") {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          rule: "NO_AUTO_LAYOUT",
          suggestion: `Wrap the ${kids.length} children of "${node.name}" in Auto Layout before slicing.`
        });
      }
      const placed = kids.flatMap((k) => {
        const b = boxed(k);
        return b === undefined ? [] : [b];
      });
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i];
          const b = placed[j];
          if (a !== undefined && b !== undefined && boxesOverlap(a.absoluteBoundingBox, b.absoluteBoundingBox)) {
            issues.push({
              nodeId: b.id,
              nodeName: b.name,
              rule: "OVERLAPPING_SIBLINGS",
              suggestion: `"${b.name}" overlaps "${a.name}"; separate or group them.`
            });
          }
        }
      }
      walk(kids);
    }
  };
  walk(selection);
  return { clean: issues.length === 0, issues };
}

export type FixPlan = Array<{ nodeId: string; mode: "HORIZONTAL" | "VERTICAL" }>;

/**
 * Plan a one-undo-step Auto Layout fix: children sharing a row centerline
 * become HORIZONTAL, children sharing a column centerline become VERTICAL.
 */
export function planPreflightFix(selection: readonly AuditNode[]): FixPlan {
  const plan: FixPlan = [];
  const walk = (nodes: readonly AuditNode[]) => {
    for (const node of nodes) {
      const placed = (node.children ?? []).flatMap((k) => {
        const b = boxed(k);
        return b === undefined ? [] : [b];
      });
      if (
        CONTAINER_TYPES.has(node.type) &&
        placed.length >= 2 &&
        node.layoutMode !== "HORIZONTAL" &&
        node.layoutMode !== "VERTICAL"
      ) {
        const rows = aligned(placed.map((k) => k.absoluteBoundingBox.y + k.absoluteBoundingBox.height / 2));
        const cols = aligned(placed.map((k) => k.absoluteBoundingBox.x + k.absoluteBoundingBox.width / 2));
        if (rows && !cols) plan.push({ nodeId: node.id, mode: "HORIZONTAL" });
        else if (cols && !rows) plan.push({ nodeId: node.id, mode: "VERTICAL" });
      }
      walk(node.children ?? []);
    }
  };
  walk(selection);
  return plan;
}

/** Minimal Figma surface the fix needs. The real PluginAPI satisfies it structurally. */
export type FixTarget = { layoutMode: string; itemSpacing: number };

export type FixApi = {
  commitUndo(): void;
  findNode(nodeId: string): FixTarget | undefined;
};

/** Apply a fix plan, then commit one undo step. Returns counts for the RPC result. */
export function applyPreflightFix(
  plan: FixPlan,
  api: FixApi
): { fixedCount: number; skippedIds: string[] } {
  let fixedCount = 0;
  const skippedIds: string[] = [];
  for (const step of plan) {
    const target = api.findNode(step.nodeId);
    if (target === undefined) {
      skippedIds.push(step.nodeId);
      continue;
    }
    target.layoutMode = step.mode;
    target.itemSpacing = 0;
    fixedCount += 1;
  }
  api.commitUndo();
  return { fixedCount, skippedIds };
}
