// How the tree canvas frames the chart: its height and the zoom transform of the first view.
// Transforms follow family-chart's convention: screen = (tree + {x, y}) * k.

export interface Size {
  width: number;
  height: number;
}

/** family-chart's `tree.dim`: the laid-out tree's size and the offset that brings its top-left to 0,0. */
export interface TreeDim extends Size {
  x_off: number;
  y_off: number;
}

export interface ZoomTransform {
  k: number;
  x: number;
  y: number;
}

/** Card name text is 13.5 px at scale 1 (styles.css .tcard-name). */
export const CARD_TEXT_PX = 13.5;
/** Smallest on-screen text the automatic view allows. */
export const MIN_TEXT_PX = 11;
export const MIN_SCALE = MIN_TEXT_PX / CARD_TEXT_PX;
export const MIN_CANVAS_PX = 520;
export const MAX_CANVAS_VH = 0.8;
/** Room for the canvas border and a little air, so a tree that fits is not clipped by rounding. */
export const CANVAS_PAD = 16;

/** The whole tree on screen, never enlarged past 1:1 (what "Ajustar ao ecrã" does). */
export function fullFit(view: Size, tree: TreeDim): ZoomTransform {
  const k = Math.min(1, view.width / tree.width, view.height / tree.height);
  return {
    k,
    x: tree.x_off + (view.width - tree.width * k) / k / 2,
    y: tree.y_off + (view.height - tree.height * k) / k / 2,
  };
}

/**
 * The first view: the full fit when it keeps card text readable; otherwise the minimum readable
 * scale, with each axis that still fits centred on the tree and each one that does not centred
 * on the root card (but never past the tree's edge, so no empty band shows), and the user pans
 * from there.
 */
export function readableFit(view: Size, tree: TreeDim, root: { x: number; y: number }, minScale = MIN_SCALE): ZoomTransform {
  const full = fullFit(view, tree);
  if (full.k >= minScale) return full;
  const k = minScale;
  const axis = (viewLen: number, treeLen: number, off: number, rootPos: number) => {
    if (treeLen * k <= viewLen) return off + (viewLen - treeLen * k) / k / 2;
    // Tree edges on screen are (t − off)·k and (t − off + treeLen)·k; keep them outside the view.
    const lo = viewLen / k + off - treeLen;
    return Math.min(off, Math.max(lo, viewLen / k / 2 - rootPos));
  };
  return { k, x: axis(view.width, tree.width, tree.x_off, root.x), y: axis(view.height, tree.height, tree.y_off, root.y) };
}

/**
 * Canvas height that follows the content: the tree's height at the scale its width allows
 * (clamped to the readable range), kept between 520 px and 80 % of the window.
 */
export function canvasHeight(width: number, viewportHeight: number, tree: Size, minScale = MIN_SCALE): number {
  const k = Math.max(minScale, Math.min(1, width / tree.width));
  const max = Math.max(MIN_CANVAS_PX, Math.floor(viewportHeight * MAX_CANVAS_VH));
  return Math.ceil(Math.min(max, Math.max(MIN_CANVAS_PX, tree.height * k + CANVAS_PAD)));
}

/**
 * family-chart's treeFit() only takes a tree size; this is the size that makes it apply `t`
 * exactly (its own scale cap of 1 holds because k ≤ 1).
 */
export function dimForTransform(view: Size, t: ZoomTransform): TreeDim {
  return { width: view.width / t.k, height: view.height / t.k, x_off: t.x, y_off: t.y };
}
