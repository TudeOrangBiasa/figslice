/** Minimal structural view of a Figma node for pre-flight analysis. */
export type AuditNode = {
  id: string;
  name: string;
  type: string;
  layoutMode?: string;
  layoutPositioning?: string;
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

const CONTAINER_TYPES: Readonly<Record<string, true>> = {
  FRAME: true,
  GROUP: true,
  COMPONENT: true,
  COMPONENT_SET: true,
  INSTANCE: true
};

const GENERIC_NAME_RE = /^(Frame|Rectangle|Ellipse|Group|Vector|Text|Component|Instance)\s*\d+$/;

const GEOMETRY_TOLERANCE_PX = 1;

type Box = { x: number; y: number; width: number; height: number };

/**
 * Read only the fields we need off a live Figma node. Spreading one drops
 * getter-backed properties such as `name`, which produced nameless issues.
 */
type Placed = { id: string; name: string; box: Box };

function place(node: AuditNode): Placed | undefined {
  const box = node.absoluteBoundingBox;
  if (box === undefined || box === null) return undefined;
  return { id: node.id, name: node.name, box };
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

/** Uniform gap, or undefined when the spacing is irregular enough that reflow would shift pixels. */
function uniformGap(values: number[]): number | undefined {
  const first = values[0];
  if (first === undefined) return undefined;
  return values.every((v) => Math.abs(v - first) <= GEOMETRY_TOLERANCE_PX) ? first : undefined;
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
      if (
        CONTAINER_TYPES[node.type] === true &&
        kids.length >= 2 &&
        node.layoutMode !== "HORIZONTAL" &&
        node.layoutMode !== "VERTICAL"
      ) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          rule: "NO_AUTO_LAYOUT",
          suggestion: `Wrap the ${kids.length} children of "${node.name}" in Auto Layout before slicing.`
        });
      }
      const placed = kids.flatMap((k) => {
        const p = place(k);
        return p === undefined ? [] : [p];
      });
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i];
          const b = placed[j];
          if (a !== undefined && b !== undefined && boxesOverlap(a.box, b.box)) {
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

export type FixPlanStep = {
  nodeId: string;
  mode: "HORIZONTAL" | "VERTICAL";
  itemSpacing: number;
  padding: [top: number, right: number, bottom: number, left: number];
};

/**
 * Plan a one-undo-step Auto Layout wrap that reproduces the current pixels:
 * layer order must match visual order, gaps and insets must be uniform, and
 * children must be centered on the container's cross axis. Anything else is
 * skipped, because Figma would reflow it into a different layout.
 */
export function planPreflightFix(selection: readonly AuditNode[]): FixPlanStep[] {
  const plan: FixPlanStep[] = [];
  const walk = (nodes: readonly AuditNode[]) => {
    for (const node of nodes) {
      const container = node.absoluteBoundingBox;
      const placed = (node.children ?? []).flatMap((k) => {
        const p = place(k);
        return p === undefined ? [] : [p];
      });
      if (
        container !== undefined &&
        container !== null &&
        CONTAINER_TYPES[node.type] === true &&
        (node.children ?? []).every((k) => k.layoutPositioning !== "ABSOLUTE") &&
        placed.length >= 2 &&
        node.layoutMode !== "HORIZONTAL" &&
        node.layoutMode !== "VERTICAL"
      ) {
        const step = planAxis(node, container, placed);
        if (step !== undefined) plan.push(step);
      }
      walk(node.children ?? []);
    }
  };
  walk(selection);
  return plan;
}

function planAxis(node: AuditNode, container: Box, placed: Placed[]): FixPlanStep | undefined {
  const rowCenters = placed.map((p) => p.box.y + p.box.height / 2);
  const colCenters = placed.map((p) => p.box.x + p.box.width / 2);
  const containerCenterY = container.y + container.height / 2;
  const containerCenterX = container.x + container.width / 2;

  // CENTER snaps every child to the container centerline, so each child must
  // already sit on it; a 4px band around the first child is not enough.
  const isRow =
    rowCenters.every((c) => Math.abs(c - containerCenterY) <= GEOMETRY_TOLERANCE_PX) &&
    placed.every((p, i) => i === 0 || p.box.x > (placed[i - 1]?.box.x ?? p.box.x));
  const isColumn =
    colCenters.every((c) => Math.abs(c - containerCenterX) <= GEOMETRY_TOLERANCE_PX) &&
    placed.every((p, i) => i === 0 || p.box.y > (placed[i - 1]?.box.y ?? p.box.y));
  if (isRow === isColumn) return undefined;

  if (isRow) {
    const gaps = placed.slice(1).map((p, i) => p.box.x - ((placed[i]?.box.x ?? 0) + (placed[i]?.box.width ?? 0)));
    const gap = uniformGap(gaps);
    if (gap === undefined) return undefined;
    const first = placed[0];
    const last = placed[placed.length - 1];
    if (first === undefined || last === undefined) return undefined;
    const left = first.box.x - container.x;
    const right = container.x + container.width - (last.box.x + last.box.width);
    if (left < 0 || right < 0) return undefined;
    // Per-gap tolerance accumulates across children; simulate the reflow and
    // reject when any child would land more than 1px from where it is now.
    let cursor = container.x + left;
    for (const p of placed) {
      if (Math.abs(cursor - p.box.x) > GEOMETRY_TOLERANCE_PX) return undefined;
      cursor += p.box.width + gap;
    }
    return { nodeId: node.id, mode: "HORIZONTAL", itemSpacing: gap, padding: [0, right, 0, left] };
  }

  const gaps = placed.slice(1).map((p, i) => p.box.y - ((placed[i]?.box.y ?? 0) + (placed[i]?.box.height ?? 0)));
  const gap = uniformGap(gaps);
  if (gap === undefined) return undefined;
  const first = placed[0];
  const last = placed[placed.length - 1];
  if (first === undefined || last === undefined) return undefined;
  const top = first.box.y - container.y;
  const bottom = container.y + container.height - (last.box.y + last.box.height);
  if (top < 0 || bottom < 0) return undefined;
  let cursor = container.y + top;
  for (const p of placed) {
    if (Math.abs(cursor - p.box.y) > GEOMETRY_TOLERANCE_PX) return undefined;
    cursor += p.box.height + gap;
  }
  return { nodeId: node.id, mode: "VERTICAL", itemSpacing: gap, padding: [top, 0, bottom, 0] };
}

/** Minimal Figma surface the fix needs. The real PluginAPI satisfies it structurally. */
export type FixTarget = {
  layoutMode: string;
  itemSpacing: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  primaryAxisAlignItems: string;
  counterAxisAlignItems: string;
  primaryAxisSizingMode: string;
  counterAxisSizingMode: string;
  layoutWrap: string;
};

export type FixApi = {
  commitUndo(): void;
  findNode(nodeId: string): FixTarget | undefined;
};

/** Apply a fix plan, then commit one undo step. Returns counts for the RPC result. */
export function applyPreflightFix(
  plan: readonly FixPlanStep[],
  api: FixApi
): { fixedCount: number; skippedIds: string[] } {
  let fixedCount = 0;
  const skippedIds: string[] = [];
  try {
    for (const step of plan) {
      const target = api.findNode(step.nodeId);
      if (target === undefined) {
        skippedIds.push(step.nodeId);
        continue;
      }
      try {
        const [top, right, bottom, left] = step.padding;
        target.layoutMode = step.mode;
        target.itemSpacing = step.itemSpacing;
        target.paddingTop = top;
        target.paddingRight = right;
        target.paddingBottom = bottom;
        target.paddingLeft = left;
        target.primaryAxisAlignItems = "MIN";
        target.counterAxisAlignItems = "CENTER";
        // Pinning both axes keeps the frame size the geometry proof assumed:
        // an AUTO counter axis would shrink the frame to its tallest child.
        target.primaryAxisSizingMode = "FIXED";
        target.counterAxisSizingMode = "FIXED";
        target.layoutWrap = "NO_WRAP";
        fixedCount += 1;
      } catch {
        skippedIds.push(step.nodeId);
      }
    }
  } finally {
    api.commitUndo();
  }
  return { fixedCount, skippedIds };
}
