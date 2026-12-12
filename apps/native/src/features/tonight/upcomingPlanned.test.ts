import { describe, expect, test } from 'bun:test';
import type { Recipe } from '@qook/shared';
import type { DayPlan } from '../../stores/weekPlan';
import { populatedUpcomingDays, upcomingPresentation } from './upcomingPlanned';

const makeRecipe = (id: string, title: string, servings = 2): Recipe =>
  ({
    id,
    title,
    timeMinutes: 25,
    servings,
    cuisine: 'Mediterranean-inspired',
    ingredients: [{ title: 'Main', role: 'main', items: [{ item: 'olive oil', quantity: '1 tbsp' }] }],
  }) as Recipe;

describe('populatedUpcomingDays', () => {
  const today = '2026-12-12'; // Saturday

  test('returns empty when no future days have a planned meal', () => {
    const plan: Record<string, DayPlan> = {
      '2026-12-12': { recipes: [makeRecipe('r0', 'Tonight Dish')], pickIndex: 0 },
      '2026-12-13': { energy: 'brain-is-fried' }, // tagged only, no recipe
      '2026-12-14': { recipes: [] }, // empty array
    };
    expect(populatedUpcomingDays(plan, today)).toEqual([]);
  });

  test('skips empty and tagged-only days and reaches across the full 6 upcoming days', () => {
    const mon = makeRecipe('r-mon', 'Miso Salmon Bowl');
    const thu = makeRecipe('r-thu', 'Feta Chickpea Shakshuka', 2);
    const fri = makeRecipe('r-fri', 'Steak and Eggs Rice Bowl');
    const nextSat = makeRecipe('r-out', 'Outside 7-day window');

    const plan: Record<string, DayPlan> = {
      '2026-12-12': { recipes: [makeRecipe('r-today', 'Today Dish')], pickIndex: 0 },
      '2026-12-13': {}, // Sunday empty
      '2026-12-14': { recipes: [mon], pickIndex: 0 }, // Monday planned
      '2026-12-15': { energy: 'after-work' }, // Tuesday tagged only
      '2026-12-16': {}, // Wednesday empty
      '2026-12-17': { recipes: [makeRecipe('r-alt', 'Alt'), thu], pickIndex: 1, servings: 4 }, // Thursday planned (index 1, scaled)
      '2026-12-18': { recipes: [fri], pickIndex: 0 }, // Friday planned (day +6)
      '2026-12-19': { recipes: [nextSat], pickIndex: 0 }, // day +7 outside rolling 7-day week
    };

    const result = populatedUpcomingDays(plan, today);
    expect(result.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-17', '2026-12-18']);
    expect(result.map((d) => d.pick.id)).toEqual(['r-mon', 'r-thu', 'r-fri']);
    expect(result[1].pick.servings).toBe(4);
  });
});

describe('upcomingPresentation', () => {
  test('returns none for 0 populated days across all column modes', () => {
    expect(upcomingPresentation(0, 0)).toBe('none');
    expect(upcomingPresentation(1, 0)).toBe('none');
    expect(upcomingPresentation(3, 0)).toBe('none');
  });

  test('uses editorial list for split spread (columns === 1) or a single populated day', () => {
    for (const count of [1, 2, 3, 4, 6]) {
      expect(upcomingPresentation(1, count)).toBe('list');
    }
    expect(upcomingPresentation(0, 1)).toBe('list');
    expect(upcomingPresentation(3, 1)).toBe('list');
  });

  test('uses equal-width grid only on wide portrait (columns === 3) for 2–3 days', () => {
    expect(upcomingPresentation(3, 2)).toBe('grid');
    expect(upcomingPresentation(3, 3)).toBe('grid');
    expect(upcomingPresentation(3, 4)).toBe('scroll');
    expect(upcomingPresentation(3, 6)).toBe('scroll');
  });

  test('uses horizontal scroll on compact portrait (columns === 0) for 2–6 days', () => {
    for (const count of [2, 3, 4, 5, 6]) {
      expect(upcomingPresentation(0, count)).toBe('scroll');
    }
  });
});
