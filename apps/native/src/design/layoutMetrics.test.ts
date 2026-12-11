import { describe, expect, test } from 'bun:test';
import {
  cappedWidth,
  classifyFormFactor,
  computeLayoutMetrics,
  type EdgeInsets,
} from './layoutMetrics';

const ins = (top: number, bottom: number, left: number, right: number): EdgeInsets => ({
  top,
  bottom,
  left,
  right,
});

describe('computeLayoutMetrics — viewport matrix', () => {
  test('iPhone SE portrait 375×667 → compact, short (647)', () => {
    const m = computeLayoutMetrics({ width: 375, height: 667, insets: ins(20, 0, 0, 0) });
    expect(m.formFactor).toBe('compact');
    expect(m.safeHeight).toBe(647);
    expect(m.isShort).toBe(true);
    expect(m.isVeryShort).toBe(false);
    expect(m.innerWidth).toBe(327);
    expect(m.isNarrowColumn).toBe(true);
    expect(m.hasVerticalRail).toBe(false);
    expect(m.paneWidths).toBe(null);
  });

  test('iPhone 16 Pro portrait 393×852 → compact, tall, 345 column not narrow', () => {
    const m = computeLayoutMetrics({ width: 393, height: 852, insets: ins(59, 34, 0, 0) });
    expect(m.formFactor).toBe('compact');
    expect(m.safeHeight).toBe(759);
    expect(m.innerWidth).toBe(345);
    expect(m.isNarrowColumn).toBe(false);
    expect(m.isShort).toBe(false);
  });

  test('iPhone Pro Max portrait 430×932 → compact, 382 column', () => {
    const m = computeLayoutMetrics({ width: 430, height: 932, insets: ins(59, 34, 0, 0) });
    expect(m.formFactor).toBe('compact');
    expect(m.innerWidth).toBe(382);
    expect(m.isNarrowColumn).toBe(false);
  });

  test('standard iPhone landscape 852×393 → compact very-short, notch is not a rail', () => {
    const m = computeLayoutMetrics({ width: 852, height: 393, insets: ins(0, 21, 59, 59) });
    expect(m.safeWidth).toBe(734);
    expect(m.safeHeight).toBe(372);
    expect(m.formFactor).toBe('compact');
    expect(m.isVeryShort).toBe(true);
    expect(m.hasVerticalRail).toBe(false);
    expect(m.foldAxis).toBe(null);
  });

  test('Duo closed 466×678, right rail → compact 334 narrow column', () => {
    const m = computeLayoutMetrics({ width: 466, height: 678, insets: ins(0, 34, 0, 84) });
    expect(m.safeWidth).toBe(382);
    expect(m.safeHeight).toBe(644);
    expect(m.innerWidth).toBe(334);
    expect(m.formFactor).toBe('compact');
    expect(m.isNarrowColumn).toBe(true);
    expect(m.isShort).toBe(true);
    expect(m.hasVerticalRail).toBe(true);
    expect(m.railSide).toBe('right');
  });

  test('Duo closed rotated 678×466 (left or right rail) → compact very-short', () => {
    for (const [insets, side] of [
      [ins(0, 34, 84, 0), 'left'],
      [ins(0, 34, 0, 84), 'right'],
    ] as const) {
      const m = computeLayoutMetrics({ width: 678, height: 466, insets });
      expect(m.safeWidth).toBe(594);
      expect(m.safeHeight).toBe(432);
      expect(m.formFactor).toBe('compact');
      expect(m.isVeryShort).toBe(true);
      expect(m.railSide).toBe(side);
    }
  });

  test('Duo open portrait 669×951 → expandedPortrait, horizontal fold', () => {
    const m = computeLayoutMetrics({ width: 669, height: 951, insets: ins(82, 34, 0, 0) });
    expect(m.safeWidth).toBe(669);
    expect(m.safeHeight).toBe(835);
    expect(m.formFactor).toBe('expandedPortrait');
    expect(m.isShort).toBe(false);
    expect(m.foldAxis).toBe('horizontal');
    expect(m.hasVerticalRail).toBe(false);
    expect(m.paneWidths).toBe(null);
  });

  test('Duo open landscape 951×669, right rail → expandedLandscape panes around the fold', () => {
    const m = computeLayoutMetrics({ width: 951, height: 669, insets: ins(0, 34, 0, 84) });
    expect(m.safeWidth).toBe(867);
    expect(m.safeHeight).toBe(635);
    expect(m.formFactor).toBe('expandedLandscape');
    expect(m.isShort).toBe(true);
    expect(m.railSide).toBe('right');
    expect(m.foldAxis).toBe('vertical');
    // Bent/unknown hinge → 40 pt band centered on x = 475.5.
    expect(m.paneWidths).toEqual({
      leftStart: 24,
      left: 431.5,
      rightStart: 495.5,
      right: 347.5,
      gap: 40,
    });
  });

  test('Duo open landscape lying flat → 24 pt fold gutter', () => {
    const m = computeLayoutMetrics({
      width: 951,
      height: 669,
      insets: ins(0, 34, 0, 84),
      hingeStatus: 'fullyOpen',
    });
    expect(m.paneWidths?.gap).toBe(24);
    expect(m.paneWidths?.left).toBe(439.5);
    expect(m.paneWidths?.rightStart).toBe(487.5);
  });

  test('half-pane modal 440×620 inside a 951×669 window → compact, no panes', () => {
    const window = computeLayoutMetrics({ width: 951, height: 669, insets: ins(0, 34, 0, 84) });
    const sheet = computeLayoutMetrics({ width: 440, height: 620, insets: ins(0, 21, 0, 0) });
    expect(window.formFactor).toBe('expandedLandscape');
    expect(sheet.formFactor).toBe('compact');
    expect(sheet.paneWidths).toBe(null);
    expect(sheet.foldAxis).toBe(null);
    expect(sheet.isShort).toBe(true);
    expect(sheet.isVeryShort).toBe(false);
  });

  test('open-landscape page sheet 652×630 → compact, but a two-pane spread', () => {
    const m = computeLayoutMetrics({ width: 652, height: 630, insets: ins(0, 21, 0, 0) });
    expect(m.formFactor).toBe('compact');
    expect(m.foldAxis).toBe(null);
    expect(m.paneWidths).toEqual({ leftStart: 24, left: 282, rightStart: 346, right: 282, gap: 40 });
    // Just under the spread width, or too short → no panes.
    expect(
      computeLayoutMetrics({ width: 599, height: 630, insets: ins(0, 21, 0, 0) }).paneWidths,
    ).toBe(null);
    expect(
      computeLayoutMetrics({ width: 678, height: 466, insets: ins(0, 34, 0, 84) }).paneWidths,
    ).toBe(null);
  });

  test('Duo Split View panes 469×669 → compact narrow, rail on the outer edge', () => {
    const left = computeLayoutMetrics({ width: 469, height: 669, insets: ins(0, 34, 84, 0) });
    const right = computeLayoutMetrics({ width: 469, height: 669, insets: ins(0, 34, 0, 84) });
    for (const m of [left, right]) {
      expect(m.safeWidth).toBe(385);
      expect(m.innerWidth).toBe(337);
      expect(m.formFactor).toBe('compact');
      expect(m.isNarrowColumn).toBe(true);
    }
    expect(left.railSide).toBe('left');
    expect(right.railSide).toBe('right');
  });
});

describe('computeLayoutMetrics — boundaries', () => {
  test('expandedPortrait width boundary 539/540', () => {
    expect(classifyFormFactor(539, 800)).toBe('compact');
    expect(classifyFormFactor(540, 800)).toBe('expandedPortrait');
  });

  test('expandedLandscape width boundary 699/700', () => {
    expect(classifyFormFactor(699, 600)).toBe('compact');
    expect(classifyFormFactor(700, 600)).toBe('expandedLandscape');
  });

  test('expanded height boundary 499/500 in both orientations', () => {
    expect(classifyFormFactor(800, 499)).toBe('compact');
    expect(classifyFormFactor(800, 500)).toBe('expandedLandscape');
    expect(classifyFormFactor(499, 499)).toBe('compact');
    expect(classifyFormFactor(540, 540)).toBe('expandedPortrait');
  });

  test('narrow column boundary 338/339', () => {
    const at = computeLayoutMetrics({ width: 386, height: 800, insets: ins(0, 0, 0, 0) });
    const above = computeLayoutMetrics({ width: 387, height: 800, insets: ins(0, 0, 0, 0) });
    expect(at.innerWidth).toBe(338);
    expect(at.isNarrowColumn).toBe(true);
    expect(above.isNarrowColumn).toBe(false);
  });

  test('0 / stale width never goes negative and stays compact', () => {
    const m = computeLayoutMetrics({ width: 0, height: 0, insets: ins(59, 34, 0, 84) });
    expect(m.safeWidth).toBe(0);
    expect(m.safeHeight).toBe(0);
    expect(m.innerWidth).toBe(0);
    expect(m.formFactor).toBe('compact');
    const nan = computeLayoutMetrics({ width: Number.NaN, height: 600, insets: ins(0, 0, 0, 0) });
    expect(nan.safeWidth).toBe(0);
    expect(nan.formFactor).toBe('compact');
  });

  test('narrow 420×620 sheet inside a 951×669 window classifies by the sheet', () => {
    const sheet = computeLayoutMetrics({ width: 420, height: 620, insets: ins(0, 0, 0, 0) });
    expect(sheet.formFactor).toBe('compact');
    expect(sheet.innerWidth).toBe(372);
  });

  test('closed hinge suppresses the fold axis', () => {
    const m = computeLayoutMetrics({
      width: 669,
      height: 951,
      insets: ins(82, 34, 0, 0),
      hingeStatus: 'closed',
    });
    expect(m.foldAxis).toBe(null);
  });

  test('vertical bar edge maps leading/trailing respecting RTL when insets are small', () => {
    const base = { width: 466, height: 678, insets: ins(0, 34, 0, 0) };
    expect(computeLayoutMetrics({ ...base, verticalBarEdge: 'trailing' }).railSide).toBe('right');
    expect(computeLayoutMetrics({ ...base, verticalBarEdge: 'leading' }).railSide).toBe('left');
    expect(
      computeLayoutMetrics({ ...base, verticalBarEdge: 'trailing', isRTL: true }).railSide,
    ).toBe('left');
  });
});

describe('cappedWidth', () => {
  test('caps by preset or number, none passes through', () => {
    expect(cappedWidth(819, 'prose')).toBe(620);
    expect(cappedWidth(334, 'prose')).toBe(334);
    expect(cappedWidth(819, 'wide')).toBe(819);
    expect(cappedWidth(819, 'none')).toBe(819);
    expect(cappedWidth(819, 540)).toBe(540);
  });
});
