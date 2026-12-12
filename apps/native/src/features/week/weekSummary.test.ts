import { describe, expect, test } from 'bun:test';
import type { Recipe } from '@qook/shared';

import { weekSummaryLine } from './weekSummary';
import type { ISODate } from './weekDates';

const days = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'] as ISODate[];
const dish = { id: 'a', title: 'Rice', servings: 2, ingredients: [] } as unknown as Recipe;

describe('weekSummaryLine', () => {
  test('empty week invites tagging', () => {
    expect(weekSummaryLine({}, days)).toBe("Tap a time on the nights you'll cook.");
  });

  test('counts planned, tagged-without-pick and open across visible days only', () => {
    const plan = {
      '2026-12-11': { recipes: [dish], pickIndex: 0, energy: 'after-work' as const },
      '2026-12-12': { energy: 'brain-is-fried' as const },
      '2026-12-20': { energy: 'got-energy' as const },
    };
    expect(weekSummaryLine(plan, days)).toBe('1 planned · 1 tagged · 2 open');
  });
});
