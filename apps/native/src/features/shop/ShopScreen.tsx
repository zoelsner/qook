import { useToday } from '../../hooks/useToday';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { GroceryCategory, GroceryItem, Timestamp } from '@qook/shared';

import { ScreenShell } from '../../components/ScreenShell';
import { BodyText, DisplayText, Mono } from '../../components/Text';
import { SquareCheckbox } from '../../components/SquareCheckbox';
import { PolishedButton } from '../../components/PolishedButton';
import { IconPill } from '../../components/painted';
import { ArrowRight, Check, ChevronRight, Copy, Share as ShareIcon } from 'lucide-react-native';
import { palette, spacing, fontFamily } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { activeStagedRecipes, useWeekPlan } from '../../stores/weekPlan';
import { copyList, shareList } from '../../lib/shoppingShare';
import { recipeCompletion } from '../../services/completeRecipe';
import {
  collectIncompleteShopMeals,
  type IncompleteShopMeal,
} from '../recipe/recipeReadiness';
import {
  aggregateIngredients,
  collectShopMeals,
  formatQuantity,
  type ShopItem,
} from './aggregateIngredients';
import { MealFilterPills } from './MealFilterPills';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { centeredGutter } from '../../design/screenLayouts';

const CATEGORY_ORDER: GroceryCategory[] = [
  'Produce',
  'Protein',
  'Dairy',
  'Pantry',
  'Frozen',
  'Bakery',
  'Other',
];

// shoppingShare helpers take the legacy GroceryItem shape. Map ShopItem onto
// that shape with local-only ids so copy/share continue to work
// without forking those helpers.
function toGroceryItem(item: ShopItem): GroceryItem {
  const ts = Date.now() as Timestamp;
  return {
    id: item.key,
    userId: 'local',
    canonicalKey: item.key,
    name: item.name,
    quantityText:
      (item.summedQuantity || item.quantities.length > 0) ? formatQuantity(item) : undefined,
    category: item.category,
    checked: false,
    source: 'recipe_import',
    sourceRecipeTitles: item.recipeTitles,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function ShopScreen() {
  const router = useRouter();
  const metrics = useLayoutMetrics();
  const { press, select } = useHaptics();
  const plan = useWeekPlan((s) => s.plan);
  const shopStaging = useWeekPlan((s) => s.shopStaging);
  const hasHydrated = useWeekPlan((s) => s.hasHydrated);
  const today = useToday();

  const staged = useMemo(
    () => (hasHydrated ? activeStagedRecipes(shopStaging, today) : []),
    [shopStaging, today, hasHydrated],
  );
  const meals = useMemo(
    () => (hasHydrated ? collectShopMeals(plan, today, staged) : []),
    [plan, today, staged, hasHydrated],
  );

  // Pill exclusions — ephemeral (spec 2026-07-13-shop-meal-pills-design.md).
  // A meal leaving the plan takes its stale exclusion with it (excludeIds
  // intersects with live meal ids).
  const [excluded, setExcluded] = useState<Record<string, boolean>>({});
  const excludeIds = useMemo(
    () => new Set(meals.filter((m) => excluded[m.id]).map((m) => m.id)),
    [meals, excluded],
  );

  const items = useMemo(
    () => (hasHydrated ? aggregateIngredients(plan, today, staged, excludeIds) : []),
    [plan, staged, today, hasHydrated, excludeIds],
  );

  // Check-offs persist (iOS can evict the app mid-shop). Prune against the
  // unfiltered list so hiding a meal behind a pill doesn't drop its checks.
  const checked = useWeekPlan((s) => s.shopChecked);
  const toggleShopChecked = useWeekPlan((s) => s.toggleShopChecked);
  const pruneShopChecked = useWeekPlan((s) => s.pruneShopChecked);
  const allItemKeys = useMemo(
    () =>
      hasHydrated
        ? (excludeIds.size ? aggregateIngredients(plan, today, staged) : items).map((i) => i.key)
        : null,
    [plan, today, staged, hasHydrated, excludeIds, items],
  );
  useEffect(() => {
    if (allItemKeys) pruneShopChecked(allItemKeys);
  }, [allItemKeys, pruneShopChecked]);

  const [copied, setCopied] = useState(false);
  const [completionTick, setCompletionTick] = useState(0);

  useEffect(
    () => recipeCompletion.subscribe(() => setCompletionTick((n) => n + 1)),
    [],
  );

  const visibleMeals = useMemo(
    () => meals.filter((m) => !excludeIds.has(m.id)),
    [meals, excludeIds],
  );
  const incompleteMeals = useMemo(
    () => collectIncompleteShopMeals(visibleMeals, (id) => recipeCompletion.get(id)),
    // completionTick invalidates memo when recipeCompletion transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleMeals, completionTick],
  );
  const allMealsHidden = meals.length > 0 && visibleMeals.length === 0;

  const onOpenRecipe = (id: string) => {
    press();
    router.push({ pathname: '/(modals)/recipe/[id]', params: { id } });
  };

  const grouped = useMemo(() => {
    const map = new Map<GroceryCategory, ShopItem[]>();
    for (const item of items) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return CATEGORY_ORDER.map((c) => ({ category: c, items: map.get(c) ?? [] })).filter(
      (g) => g.items.length > 0,
    );
  }, [items]);

  const totalItems = items.length;
  const remaining = items.filter((i) => !checked[i.key]).length;
  const uncheckedGrocery = useMemo(
    () => items.filter((i) => !checked[i.key]).map(toGroceryItem),
    [items, checked],
  );

  const handleToggle = (key: string) => {
    select();
    toggleShopChecked(key);
  };

  const handleTogglePill = (id: string) => {
    select();
    setExcluded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);

  const listEmpty = remaining === 0;

  const handleCopy = async () => {
    select();
    const ok = await copyList(uncheckedGrocery);
    if (ok) setCopied(true);
  };

  const handleShare = async () => {
    select();
    await shareList(uncheckedGrocery);
  };

  // Cap filter pill bleed at 24 pt so pills don't stretch far past the
  // centered 620 pt shopping list on wide Duo surfaces.
  const pillBleed = Math.min(24, centeredGutter(metrics, 'prose'));

  return (
    <ScreenShell tabScreen horizontalPadding={24} maxWidth="prose">
      <View style={styles.masthead}>
        <DisplayText size={20} color={palette.ink}>qook</DisplayText>
        <Mono size={10} color={palette.textSecondary}>
          {remaining} left · {meals.length} {meals.length === 1 ? 'recipe' : 'recipes'}
        </Mono>
      </View>
      <View style={styles.mastheadRule} />

      <View style={{ height: spacing.md + 2 }} />
      <View style={styles.titleRow}>
        <DisplayText
          size={34}
          color={palette.primary}
          style={[styles.displayTitle, styles.titleText]}
        >
          Shopping{' '}
          <Text style={styles.titleItalic}>list</Text>
        </DisplayText>
        <View style={styles.titleActions}>
          <IconPill
            onPress={handleCopy}
            accessibilityLabel="Copy list"
            disabled={listEmpty}
            style={listEmpty ? styles.actionDisabled : null}
          >
            {copied ? (
              <Check size={16} color={palette.ink} strokeWidth={2.2} />
            ) : (
              <Copy size={16} color={palette.ink} strokeWidth={1.8} />
            )}
          </IconPill>
          <IconPill
            onPress={handleShare}
            accessibilityLabel="Share list"
            disabled={listEmpty}
            style={listEmpty ? styles.actionDisabled : null}
          >
            <ShareIcon size={16} color={palette.ink} strokeWidth={1.8} />
          </IconPill>
        </View>
      </View>

      <View style={{ height: spacing.sm }} />

      {meals.length >= 2 ? (
        <>
          <MealFilterPills
            meals={meals}
            excluded={excludeIds}
            onToggle={handleTogglePill}
            edgeBleed={pillBleed}
          />
          <View style={{ height: spacing.sm + 2 }} />
        </>
      ) : null}

      {!hasHydrated ? null : allMealsHidden ? (
        <View style={styles.filteredEmpty}>
          <BodyText size={14} color={palette.textSecondary} weight="medium">
            Every meal is hidden — tap a pill to bring its ingredients back.
          </BodyText>
        </View>
      ) : totalItems === 0 && incompleteMeals.length > 0 ? (
        <PendingShop
          incompleteMeals={incompleteMeals}
          onOpenRecipe={onOpenRecipe}
        />
      ) : totalItems === 0 ? (
        <EmptyShop
          onOpenWeek={() => {
            press();
            router.push('/(tabs)/week');
          }}
        />
      ) : (
        <>
          {incompleteMeals.length > 0 ? (
            <PendingNotice
              incompleteMeals={incompleteMeals}
              onOpenRecipe={onOpenRecipe}
            />
          ) : null}
          {grouped.map(({ category, items: groupItems }, idx) => (
            <View key={category} style={idx > 0 ? { marginTop: spacing.md } : null}>
              <View style={styles.sectionDivider}>
                <View style={styles.sectionRule} />
                <Mono size={10} bold color={palette.accentDeep}>
                  {category}
                </Mono>
                <View style={styles.sectionRule} />
              </View>
              {groupItems.map((item) => (
                <ShopRow
                  key={item.key}
                  item={item}
                  checked={!!checked[item.key]}
                  onToggle={() => handleToggle(item.key)}
                />
              ))}
            </View>
          ))}
        </>
      )}

      <View style={{ height: spacing.lg }} />
    </ScreenShell>
  );
}

function incompleteStatusCopy(readiness: IncompleteShopMeal['readiness']): {
  kicker: string;
  action: string;
  isError: boolean;
} {
  if (readiness === 'fresh-idea') {
    return { kicker: 'needs a new idea', action: 'Open to replace', isError: true };
  }
  if (readiness === 'retry') {
    return { kicker: 'needs retry', action: 'Open to retry', isError: true };
  }
  if (readiness === 'unfinished') {
    return { kicker: 'unfinished', action: 'Open to finish', isError: false };
  }
  return { kicker: 'finishing now', action: 'Open recipe', isError: false };
}

function PendingShop({
  incompleteMeals,
  onOpenRecipe,
}: {
  incompleteMeals: IncompleteShopMeal[];
  onOpenRecipe: (id: string) => void;
}) {
  const allFinishing = incompleteMeals.every((m) => m.readiness === 'finishing');
  const hasError = incompleteMeals.some(
    (m) => m.readiness === 'retry' || m.readiness === 'fresh-idea',
  );

  return (
    <View style={styles.empty}>
      <Mono
        size={10}
        bold
        color={hasError ? palette.destructive : palette.accentDeep}
      >
        {allFinishing ? 'finishing recipes' : hasError ? 'needs attention' : 'unfinished recipes'}
      </Mono>
      <View style={{ height: spacing.xs }} />
      <DisplayText size={24} color={palette.ink} style={styles.emptyTitle}>
        {allFinishing ? 'Writing your ingredients\u2026' : 'Ingredients aren\u2019t ready yet.'}
      </DisplayText>
      <View style={{ height: spacing.sm }} />
      <BodyText size={14} color={palette.textSecondary} weight="medium">
        {allFinishing
          ? 'Your planned recipes are being written now. Ingredients will appear here automatically once ready.'
          : 'Open a dish below to finish writing or retry it so its ingredients land here.'}
      </BodyText>
      <View style={{ height: spacing.md }} />
      <IncompleteMealRows meals={incompleteMeals} onOpenRecipe={onOpenRecipe} />
    </View>
  );
}

function PendingNotice({
  incompleteMeals,
  onOpenRecipe,
}: {
  incompleteMeals: IncompleteShopMeal[];
  onOpenRecipe: (id: string) => void;
}) {
  const hasError = incompleteMeals.some(
    (m) => m.readiness === 'retry' || m.readiness === 'fresh-idea',
  );
  return (
    <View style={styles.pendingBanner}>
      <Mono
        size={9}
        bold
        color={hasError ? palette.destructive : palette.accentDeep}
      >
        {hasError ? 'some ingredients missing' : 'still finishing'}
      </Mono>
      <View style={{ height: spacing.xs }} />
      <IncompleteMealRows meals={incompleteMeals} onOpenRecipe={onOpenRecipe} />
    </View>
  );
}

function IncompleteMealRows({
  meals,
  onOpenRecipe,
}: {
  meals: IncompleteShopMeal[];
  onOpenRecipe: (id: string) => void;
}) {
  return (
    <View>
      {meals.map(({ recipe, readiness }, idx) => {
        const copy = incompleteStatusCopy(readiness);
        return (
          <Pressable
            key={recipe.id}
            onPress={() => onOpenRecipe(recipe.id)}
            accessibilityRole="button"
            accessibilityLabel={`${recipe.title}: ${copy.action}`}
            style={({ pressed }) => [
              styles.incompleteRow,
              idx === meals.length - 1 ? styles.incompleteRowLast : null,
              pressed ? { opacity: 0.75 } : null,
            ]}
          >
            <View style={styles.incompleteRowBody}>
              <BodyText size={14} weight="semi" color={palette.ink} numberOfLines={2}>
                {recipe.title}
              </BodyText>
              <Mono
                size={9}
                bold
                color={copy.isError ? palette.destructive : palette.textSecondary}
              >
                {copy.kicker} · {copy.action}
              </Mono>
            </View>
            <ChevronRight size={16} color={palette.textTertiary} strokeWidth={2} />
          </Pressable>
        );
      })}
    </View>
  );
}

function EmptyShop({ onOpenWeek }: { onOpenWeek: () => void }) {
  return (
    <View style={styles.empty}>
      <Mono size={10} bold color={palette.accentDeep}>
        nothing planned
      </Mono>
      <View style={{ height: spacing.xs }} />
      <DisplayText size={24} color={palette.ink} style={styles.emptyTitle}>
        No ingredients yet.
      </DisplayText>
      <View style={{ height: spacing.sm }} />
      <BodyText size={14} color={palette.textSecondary} weight="medium">
        Plan a few dinners and everything you need lands here in one list.
      </BodyText>
      <View style={{ height: spacing.md }} />
      <PolishedButton
        label="Plan your week"
        tone="forest"
        onPress={onOpenWeek}
        trailingIcon={<ArrowRight size={14} color={palette.surface} />}
      />
    </View>
  );
}

// Same row anatomy as the recipe detail's IngredientRow: box + name flex,
// qty right, hairline separator. One grocery line = one ingredient line.
function ShopRow({
  item,
  checked,
  onToggle,
}: {
  item: ShopItem;
  checked: boolean;
  onToggle: () => void;
}) {
  const quantity = formatQuantity(item);
  // Bind each amount to its unit ("6 cloves") so a narrow column breaks only
  // between parts, never stranding a unit word on its own line.
  const displayQuantity = quantity.replace(/([\d⅛¼⅓⅜½⅝⅔¾⅞]) (?=[^\s+])/g, '$1\u00A0');

  return (
    <Pressable
      onPress={onToggle}
      style={({ pressed }) => [styles.row, pressed ? { opacity: 0.85 } : null]}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${quantity}${checked ? ', checked' : ''}`}
      accessibilityState={{ checked }}
    >
      <SquareCheckbox checked={checked} size={22} />
      <BodyText
        size={16}
        weight="semi"
        color={checked ? palette.textSecondary : palette.ink}
        style={[
          styles.rowName,
          checked ? { textDecorationLine: 'line-through' } : null,
        ]}
      >
        {item.name}
      </BodyText>
      <Mono
        size={12}
        color={checked ? palette.textTertiary : palette.textSecondary}
        style={styles.rowQty}
      >
        {displayQuantity}
      </Mono>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  masthead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  mastheadRule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.statRuleColor,
    marginTop: spacing.sm,
  },
  filteredEmpty: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleText: {
    flexShrink: 1,
  },
  titleActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  actionDisabled: {
    opacity: 0.4,
  },
  displayTitle: {
    letterSpacing: -0.8,
    lineHeight: 40,
  },
  titleItalic: {
    fontFamily: fontFamily.displayItalic,
    color: palette.accent,
  },
  sectionDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 2,
  },
  sectionRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.statRuleColor,
  },
  // Menu-line grocery row: box · name ····· qty, on one text baseline (the
  // checkbox is a View, so its baseline is its bottom edge — same effect as
  // the mockup's translateY on the box).
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.ingredientRowBorder,
  },
  rowName: {
    flex: 1,
    letterSpacing: -0.15,
    lineHeight: 20,
  },
  // Same guard as the detail modal's ingredientQty: long descriptive
  // quantities wrap right-aligned instead of crushing the name column.
  rowQty: {
    letterSpacing: 1.2,
    flexShrink: 1,
    maxWidth: '50%',
    textAlign: 'right',
  },
  empty: {
    borderRadius: 22,
    padding: spacing.lg,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
  pendingBanner: {
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: palette.well,
    marginBottom: spacing.md,
  },
  incompleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(42, 58, 38, 0.1)',
  },
  incompleteRowLast: {
    borderBottomWidth: 0,
  },
  incompleteRowBody: {
    flex: 1,
    gap: 2,
  },
  emptyTitle: {
    letterSpacing: -0.4,
    lineHeight: 28,
  },
});
