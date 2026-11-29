import { describe, expect, it } from 'vitest';
import { CANVAS_PAD, CARD_TEXT_PX, MIN_SCALE, canvasHeight, dimForTransform, fullFit, readableFit } from './treeView';

const view = { width: 1000, height: 600 };

describe('fullFit', () => {
  it('never enlarges a small tree past 1:1 and centres it', () => {
    const t = fullFit(view, { width: 500, height: 300, x_off: 10, y_off: 20 });
    expect(t.k).toBe(1);
    expect(t.x).toBe(10 + 250);
    expect(t.y).toBe(20 + 150);
  });

  it('shrinks a big tree to the tighter axis', () => {
    expect(fullFit(view, { width: 4000, height: 600, x_off: 0, y_off: 0 }).k).toBe(0.25);
  });
});

describe('readableFit', () => {
  it('keeps the full fit while text stays readable', () => {
    const tree = { width: 1100, height: 500, x_off: 0, y_off: 0 };
    expect(readableFit(view, tree, { x: 0, y: 0 })).toEqual(fullFit(view, tree));
  });

  it('stops at the readable minimum and centres the root on the axis that overflows', () => {
    // Wide like a 4-generation tree: a full fit would draw card text at about 3 px.
    const tree = { width: 4800, height: 400, x_off: 2400, y_off: 50 };
    const root = { x: 300, y: 120 };
    const t = readableFit(view, tree, root);
    expect(t.k).toBeCloseTo(MIN_SCALE);
    expect(t.k * CARD_TEXT_PX).toBeGreaterThanOrEqual(11 - 1e-9);
    // Horizontal: the root lands in the middle of the screen.
    expect((root.x + t.x) * t.k).toBeCloseTo(view.width / 2);
    // Vertical: the tree fits, so it is centred as a whole.
    const top = (-tree.y_off + t.y) * t.k;
    expect(top).toBeCloseTo((view.height - tree.height * t.k) / 2);
  });

  it('does not pan past the edge of the tree when the root sits near it', () => {
    const tree = { width: 4800, height: 400, x_off: 100, y_off: 50 };
    // Root at the far left: centring it would show an empty band left of the tree.
    const t = readableFit(view, tree, { x: -80, y: 0 });
    expect((-tree.x_off + t.x) * t.k).toBeCloseTo(0);
    // Root at the far right: the tree's right edge meets the view's right edge.
    const r = readableFit(view, tree, { x: 4650, y: 0 });
    expect((-tree.x_off + tree.width + r.x) * r.k).toBeCloseTo(view.width);
  });

  it('is applied exactly through the size family-chart fits to', () => {
    const t = { k: 0.8, x: -120, y: 40 };
    const dim = dimForTransform(view, t);
    expect(fullFit(view, dim)).toEqual(t);
  });
});

describe('canvasHeight', () => {
  it('follows the content between 520 px and 80 % of the window', () => {
    expect(canvasHeight(1000, 1000, { width: 800, height: 300 })).toBe(520);
    expect(canvasHeight(1000, 1000, { width: 800, height: 700 })).toBe(700 + CANVAS_PAD);
    expect(canvasHeight(1000, 1000, { width: 800, height: 2000 })).toBe(800);
  });

  it('uses the scale the width allows, never below the readable minimum', () => {
    // Twice as wide as the canvas: half scale would be unreadable, so the minimum applies.
    expect(canvasHeight(1000, 2000, { width: 2000, height: 1000 })).toBe(Math.ceil(1000 * MIN_SCALE + CANVAS_PAD));
  });

  it('keeps 520 px on a short window', () => {
    expect(canvasHeight(1000, 500, { width: 800, height: 2000 })).toBe(520);
  });
});
