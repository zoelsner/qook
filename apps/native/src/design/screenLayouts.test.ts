import { describe, expect, test } from 'bun:test';
import { computeLayoutMetrics, type EdgeInsets } from './layoutMetrics';
import {
  centeredGutter,
  cookModeLayout,
  DECK_INLINE_ACTION_FLEX,
  deckCardLayout,
  deckSplitCopyHeight,
  deckStackHeight,
  recipeDetailLayout,
  tonightLayout,
  weekLayout,
} from './screenLayouts';

const ins = (top: number, bottom: number, left: number, right: number): EdgeInsets => ({
  top,
  bottom,
  left,
  right,
});

const iphone16Pro = computeLayoutMetrics({ width: 393, height: 852, insets: ins(59, 34, 0, 0) });
const iphoneSE = computeLayoutMetrics({ width: 375, height: 667, insets: ins(20, 0, 0, 0) });
const phoneLandscape = computeLayoutMetrics({
  width: 852,
  height: 393,
  insets: ins(0, 21, 59, 59),
});
const duoClosed = computeLayoutMetrics({ width: 466, height: 678, insets: ins(0, 34, 0, 84) });
const duoSplitLeft = computeLayoutMetrics({ width: 469, height: 669, insets: ins(0, 34, 84, 0) });
const duoOpenPortrait = computeLayoutMetrics({
  width: 669,
  height: 951,
  insets: ins(82, 34, 0, 0),
});
const duoOpenLandscape = computeLayoutMetrics({
  width: 951,
  height: 669,
  insets: ins(0, 34, 0, 84),
});
// Modal surfaces measured in their own box (inside the sheet's
// top/left/right SafeAreaView — only the bottom inset still applies).
// Partially open (130° hinge): iOS puts the sheet in the left half-pane.
const deckHalfPane = computeLayoutMetrics({
  width: 440,
  height: 620,
  insets: ins(0, 21, 0, 0),
  gutter: 20,
});
// Open landscape: the centered native page sheet, just under 700 pt.
const deckOpenSheet = computeLayoutMetrics({
  width: 652,
  height: 630,
  insets: ins(0, 21, 0, 0),
  gutter: 20,
});
const recipeOpenSheet = computeLayoutMetrics({
  width: 652,
  height: 630,
  insets: ins(0, 21, 0, 0),
});
// Closed Duo rotated 678×466 (plan matrix: insets 0/34/0/84): the deck's
// measured box is 594×466 once the rail is padded off.
const deckClosedLandscape = computeLayoutMetrics({
  width: 594,
  height: 466,
  insets: ins(0, 34, 0, 0),
  gutter: 20,
});

describe('tonightLayout', () => {
  test('standard iPhones keep the 190 plate with its gutter bleed', () => {
    for (const m of [iphone16Pro, iphoneSE]) {
      const t = tonightLayout(m);
      expect(t.split).toBe(false);
      expect(t.heroPlate).toBe(190);
      expect(t.heroBleed).toBe(20);
      expect(t.morePicksColumns).toBe(1);
      expect(t.upcomingColumns).toBe(0);
    }
    // 345 + 20 − 190 − 8
    expect(tonightLayout(iphone16Pro).heroUnderline).toBe(167);
  });

  test('Duo closed / Split View: no bleed toward the rail, 136 plate, full-width hook', () => {
    for (const m of [duoClosed, duoSplitLeft]) {
      const t = tonightLayout(m);
      expect(t.heroBleed).toBe(0);
      expect(t.heroPlate).toBe(136);
      expect(t.fullWidthHook).toBe(true);
      expect(t.heroUnderline <= m.innerWidth - 136).toBe(true);
    }
    expect(tonightLayout(duoClosed).heroUnderline).toBe(190);
  });

  test('Duo open portrait: no edge bleed, 184 plate, 2-up swaps, 3-up upcoming', () => {
    const t = tonightLayout(duoOpenPortrait);
    expect(t.heroBleed).toBe(0);
    expect(t.heroPlate).toBe(184);
    expect(t.fullWidthHook).toBe(false);
    expect(t.morePicksColumns).toBe(2);
    expect(t.upcomingColumns).toBe(3);
    expect(t.split).toBe(false);
  });

  test('Duo open landscape: two panes with vertical upcoming list when secondary exists, centered prose when solo', () => {
    const t = tonightLayout(duoOpenLandscape, { hasSecondary: true });
    expect(t.split).toBe(true);
    expect(t.heroColumnWidth).toBe(431.5);
    expect(t.sideColumnWidth).toBe(347.5);
    expect(t.heroPlate).toBe(181);
    expect(t.heroBleed).toBe(0);
    expect(t.upcomingColumns).toBe(1);
    expect(t.morePicksColumns).toBe(1);

    // Rail on the hero (left) side: plate scales down to 42% so the 33 pt title
    // keeps readable width instead of squeezing to ~131 pt.
    const leftRail = computeLayoutMetrics({
      width: 951,
      height: 669,
      insets: ins(0, 34, 84, 0),
    });
    const tl = tonightLayout(leftRail, { hasSecondary: true });
    expect(tl.split).toBe(true);
    expect(tl.heroColumnWidth).toBe(347.5);
    expect(tl.heroPlate).toBe(146);
    expect(tl.heroColumnWidth - tl.heroPlate - 8 >= 190).toBe(true);

    const solo = tonightLayout(duoOpenLandscape, { hasSecondary: false });
    expect(solo.split).toBe(false);
    expect(solo.heroColumnWidth).toBe(620);
    expect(solo.heroPlate).toBe(208);
    expect(solo.heroBleed).toBe(0);
    expect(solo.upcomingColumns).toBe(0);
  });

  test('phone and Duo closed landscape stay compact with 144 plate and compact spacing', () => {
    const t = tonightLayout(phoneLandscape);
    expect(t.split).toBe(false);
    expect(t.heroPlate).toBe(144);
    expect(t.compactSpacing).toBe(true);
  });

  test('stale zero width never yields negative sizes', () => {
    const t = tonightLayout(computeLayoutMetrics({ width: 0, height: 0, insets: ins(0, 0, 0, 0) }));
    expect(t.heroUnderline).toBe(0);
    expect(t.brandUnderline).toBe(0);
  });
});

describe('weekLayout', () => {
  test('narrow columns stack populated rows; 16 Pro does not', () => {
    expect(weekLayout(duoClosed).stackedRows).toBe(true);
    expect(weekLayout(duoSplitLeft).stackedRows).toBe(true);
    expect(weekLayout(iphone16Pro).stackedRows).toBe(false);
  });

  test('very short surfaces scroll the whole screen', () => {
    expect(weekLayout(phoneLandscape).scrollWholeScreen).toBe(true);
    expect(
      weekLayout(computeLayoutMetrics({ width: 678, height: 466, insets: ins(0, 34, 84, 0) }))
        .scrollWholeScreen,
    ).toBe(true);
    expect(weekLayout(duoClosed).scrollWholeScreen).toBe(false);
  });

  test('only open landscape splits; open portrait uses compact row padding', () => {
    expect(weekLayout(duoOpenLandscape).split).toBe(true);
    expect(weekLayout(duoOpenLandscape).compactRowPadding).toBe(false);
    expect(weekLayout(duoOpenPortrait).split).toBe(false);
    expect(weekLayout(duoOpenPortrait).compactRowPadding).toBe(true);
  });
});

describe('centeredGutter', () => {
  test('equals the shell gutter when content is not capped', () => {
    expect(centeredGutter(iphone16Pro, 'prose')).toBe(24);
    expect(centeredGutter(duoClosed, 'prose')).toBe(24);
  });

  test('grows by half the centering slack on wide surfaces', () => {
    // innerWidth 819 capped to 620 → (819 − 620) / 2 + 24
    expect(centeredGutter(duoOpenLandscape, 'prose')).toBe(123.5);
    // innerWidth 621 capped to 620
    expect(centeredGutter(duoOpenPortrait, 'prose')).toBe(24.5);
    expect(centeredGutter(duoOpenLandscape, 'none')).toBe(24);
  });
});

describe('deckCardLayout', () => {
  test('compact art height steps down on short / very short surfaces', () => {
    expect(deckCardLayout(iphone16Pro).artHeight).toBe(300);
    expect(deckCardLayout(duoClosed).artHeight).toBe(205);
    expect(deckCardLayout(iphone16Pro).orientation).toBe('vertical');
    expect(deckCardLayout(iphone16Pro).maxWidth).toBe(undefined);
  });

  test('open portrait centers a 460 pt vertical card', () => {
    const d = deckCardLayout(duoOpenPortrait);
    expect(d.orientation).toBe('vertical');
    expect(d.maxWidth).toBe(460);
    expect(d.artHeight).toBe(330);
  });

  test('open landscape splits horizontally with a clamped card height', () => {
    const d = deckCardLayout(duoOpenLandscape);
    expect(d.orientation).toBe('horizontal');
    expect(d.maxWidth).toBe(780);
    // safeHeight 635 − 260 chrome = 375
    expect(d.cardHeight).toBe(375);
    expect(d.artHeight).toBe(375);
    const roomy = deckCardLayout(
      computeLayoutMetrics({ width: 951, height: 760, insets: ins(0, 34, 0, 84) }),
    );
    // 726 − 260 = 466 → capped at 430
    expect(roomy.cardHeight).toBe(430);
    const squat = deckCardLayout(
      computeLayoutMetrics({ width: 951, height: 560, insets: ins(0, 34, 0, 84) }),
    );
    // 526 − 260 = 266 → floored at 340
    expect(squat.cardHeight).toBe(340);
  });
});

describe('deckCardLayout — measured modal surfaces', () => {
  test('half-pane sheet (440×620 in a 951×669 window) gets the compact vertical card', () => {
    expect(deckHalfPane.formFactor).toBe('compact');
    expect(deckHalfPane.formFactor).not.toBe(duoOpenLandscape.formFactor);
    const d = deckCardLayout(deckHalfPane);
    expect(d.orientation).toBe('vertical');
    expect(d.inlineActions).toBe(false);
    expect(d.maxWidth).toBe(undefined);
    expect(d.artHeight).toBe(205);
    // Window-based classification is what crushed the card into the pane.
    expect(deckCardLayout(duoOpenLandscape).orientation).toBe('horizontal');
    // 68 + 205 + 154 + 32 + 116 = 575 ≤ 599
    expect(deckStackHeight(d) <= deckHalfPane.safeHeight).toBe(true);
  });

  test('closed landscape 678×466: art, copy and both action rows fit the safe height', () => {
    expect(deckClosedLandscape.formFactor).toBe('compact');
    expect(deckClosedLandscape.isVeryShort).toBe(true);
    const d = deckCardLayout(deckClosedLandscape);
    expect(d.orientation).toBe('horizontal');
    expect(d.inlineActions).toBe(false);
    expect(deckClosedLandscape.safeHeight).toBe(432);
    // 432 safe − 216 chrome − 8 slack = 208
    expect(d.cardHeight).toBe(208);
    expect(d.artHeight).toBe(208);
    expect(d.titleLines).toBe(3);
    expect(d.hookLines).toBe(2);
    expect(deckSplitCopyHeight(d) <= d.cardHeight!).toBe(true);
    // 68 + 208 + 32 + (54 + 8 + 54) = 424 ≤ 432
    expect(deckStackHeight(d)).toBe(424);
    expect(deckStackHeight(d) <= deckClosedLandscape.safeHeight).toBe(true);
  });

  test('phone landscape 852×393 trims copy lines so every button stays above the fold', () => {
    const d = deckCardLayout(phoneLandscape);
    expect(d.orientation).toBe('horizontal');
    expect(d.inlineActions).toBe(false);
    // 372 − 216 − 8 = 148
    expect(d.cardHeight).toBe(148);
    expect(d.titleLines).toBe(2);
    expect(d.hookLines).toBe(0);
    expect(deckSplitCopyHeight(d) <= d.cardHeight!).toBe(true);
    expect(deckStackHeight(d) <= phoneLandscape.safeHeight).toBe(true);
  });

  test('narrow very-short surfaces keep the vertical card', () => {
    const d = deckCardLayout(
      computeLayoutMetrics({ width: 420, height: 380, insets: ins(0, 21, 0, 0), gutter: 20 }),
    );
    expect(d.orientation).toBe('vertical');
    expect(d.artHeight).toBe(160);
  });

  test('open-landscape page sheet (652 pt) keeps the split card and one-row actions', () => {
    expect(deckOpenSheet.formFactor).toBe('compact');
    const d = deckCardLayout(deckOpenSheet);
    expect(d.orientation).toBe('horizontal');
    expect(d.inlineActions).toBe(true);
    expect(d.maxWidth).toBe(612);
    // 609 − 260 = 349
    expect(d.cardHeight).toBe(349);
    expect(deckStackHeight(d) <= deckOpenSheet.safeHeight).toBe(true);
    // "Cook this tonight →" needs ~222 pt (≈178 pt label + 44 pt padding) and
    // "Save for later" ~174 pt — the flex shares leave both on one line.
    const { toss, keep, cook } = DECK_INLINE_ACTION_FLEX;
    const row = d.maxWidth! - 2 * 8;
    const share = (f: number) => (row * f) / (toss + keep + cook);
    expect(share(cook) >= 222).toBe(true);
    expect(share(keep) >= 174).toBe(true);
  });
});

describe('recipeDetailLayout', () => {
  test('compact keeps the full-bleed hero, sized by height', () => {
    const tall = recipeDetailLayout(iphone16Pro, false);
    expect(tall.split).toBe(false);
    expect(tall.compactHeader).toBe(false);
    expect(tall.heroHeight).toBe(340);
    expect(recipeDetailLayout(duoClosed, false).heroHeight).toBe(220);
    expect(recipeDetailLayout(phoneLandscape, false).heroHeight).toBe(170);
  });

  test('open portrait: compact header + two ingredient columns', () => {
    const r = recipeDetailLayout(duoOpenPortrait, false);
    expect(r.compactHeader).toBe(true);
    expect(r.ingredientColumns).toBe(2);
    expect(r.split).toBe(false);
  });

  test('open landscape: cookbook spread pages meet at the fold', () => {
    const r = recipeDetailLayout(duoOpenLandscape, false);
    expect(r.split).toBe(true);
    expect(r.leftPage).toBe(455.5);
    expect(r.rightPage).toBe(371.5);
    expect(r.spineGap).toBe(40);
    // left inset 0 + left page + gap/2 lands exactly on x = 475.5
    expect(r.leftPage + r.spineGap / 2).toBe(951 / 2);
  });

  test('open-landscape page sheet (~652×630) still opens the Ingredients | Moves spread', () => {
    expect(recipeOpenSheet.formFactor).toBe('compact');
    const r = recipeDetailLayout(recipeOpenSheet, false);
    expect(r.split).toBe(true);
    expect(r.spineGap).toBe(40);
    // Equal 306 pt pages (258 pt of copy inside each page's 24 pt section
    // padding) meeting at the sheet's center, which iOS puts on the fold.
    expect(r.leftPage).toBe(306);
    expect(r.rightPage).toBe(306);
    expect(r.leftPage + r.spineGap / 2).toBe(652 / 2);
    expect(r.leftPage + r.spineGap + r.rightPage).toBe(652);
    // Pages too narrow for the plate-beside-title header keep a compact 104 pt hero
    // so ingredients appear above the fold beside The Moves.
    expect(r.compactHeader).toBe(false);
    expect(r.heroHeight).toBe(104);
    expect(r.compactSectionGap).toBe(true);
    expect(r.ingredientColumns).toBe(1);
    // Narrow pages step the dish title down so it doesn't stack 4-deep
    // beside the protein chip; the full-window spread keeps 34.
    expect(r.titleSize).toBe(28);
    expect(r.titleUnderline).toBe(160);
    expect(recipeDetailLayout(duoOpenLandscape, false).titleSize).toBe(34);
    expect(recipeDetailLayout(iphone16Pro, false).titleSize).toBe(34);
    // Below the spread width, a single column.
    const narrow = computeLayoutMetrics({ width: 599, height: 630, insets: ins(0, 21, 0, 0) });
    expect(recipeDetailLayout(narrow, false).split).toBe(false);
  });

  test('unfinished recipes never split or grid', () => {
    expect(recipeDetailLayout(recipeOpenSheet, true).split).toBe(false);
    expect(recipeDetailLayout(duoOpenLandscape, true).split).toBe(false);
    expect(recipeDetailLayout(duoOpenPortrait, true).ingredientColumns).toBe(1);
  });
});

describe('cookModeLayout', () => {
  test('open landscape: countertop spread meets at the fold, no ingredient toggle', () => {
    const c = cookModeLayout(duoOpenLandscape);
    expect(c.split).toBe(true);
    expect(c.ingredientToggle).toBe(false);
    expect(c.leftStart + c.leftPage + c.spineGap / 2).toBe(951 / 2);
    expect(c.stepColumnWidth).toBe(c.rightPage);
    expect(c.leadSize).toBe(24);
  });

  test('open portrait centers a prose step column with the largest type', () => {
    const c = cookModeLayout(duoOpenPortrait);
    expect(c.split).toBe(false);
    expect(c.ingredientToggle).toBe(true);
    expect(c.stepColumnWidth).toBe(620);
    expect(c.leadSize).toBe(28);
    expect(c.restSize).toBe(24);
  });

  test('phones and closed Duo get one full-width column; short landscape steps type down', () => {
    const phone = cookModeLayout(iphone16Pro);
    expect([phone.split, phone.ingredientToggle, phone.leadSize]).toEqual([false, true, 26]);
    expect(cookModeLayout(duoClosed).stepColumnWidth).toBe(duoClosed.innerWidth);
    const landscape = cookModeLayout(phoneLandscape);
    expect([landscape.split, landscape.leadSize, landscape.restSize]).toEqual([false, 22, 18]);
  });
});
