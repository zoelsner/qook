import { describe, expect, test } from 'bun:test';
import {
  MAX_ROTATION_DEG,
  resolveSwipe,
  swipeRotation,
  throwTarget,
} from './swipeDecision';

describe('resolveSwipe', () => {
  test('distance threshold is a quarter of the measured card width', () => {
    // 460 pt card (Duo open portrait): 115 pt is the line.
    expect(resolveSwipe(115, 0, 460)).toBe(null);
    expect(resolveSwipe(116, 0, 460)).toBe('like');
    expect(resolveSwipe(-116, 0, 460)).toBe('pass');
  });

  test('a narrower card throws on less travel than the window would require', () => {
    // Would not throw against a 951 pt window (25% = 237.75)...
    expect(resolveSwipe(130, 0, 951)).toBe(null);
    // ...but does against the 460 pt card actually under the finger.
    expect(resolveSwipe(130, 0, 460)).toBe('like');
  });

  test('velocity throws regardless of distance, in the fling direction', () => {
    expect(resolveSwipe(0, 900, 345)).toBe('like');
    expect(resolveSwipe(0, -900, 345)).toBe('pass');
    expect(resolveSwipe(10, -900, 345)).toBe('like');
    expect(resolveSwipe(20, 799, 345)).toBe(null);
  });

  test('zero / stale width never throws on distance alone', () => {
    expect(resolveSwipe(500, 0, 0)).toBe(null);
    expect(resolveSwipe(0, 1200, 0)).toBe('like');
  });
});

describe('throwTarget', () => {
  test('always clears the viewport', () => {
    expect(throwTarget('like', 951, 460)).toBe(1426.5);
    expect(throwTarget('pass', 951, 460)).toBe(-1426.5);
    // A stale tiny viewport still uses the card width.
    expect(throwTarget('like', 0, 345)).toBe(517.5);
  });
});

describe('swipeRotation', () => {
  test('scales with the measured card width', () => {
    expect(swipeRotation(460, 460)).toBe(MAX_ROTATION_DEG);
    expect(swipeRotation(-230, 460)).toBe(-MAX_ROTATION_DEG / 2);
    expect(swipeRotation(100, 0)).toBe(0);
  });
});
