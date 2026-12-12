import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import type { Recipe } from '@qook/shared';

import { RingSpinner } from '../../components/RingSpinner';
import { ScreenShell } from '../../components/ScreenShell';
import { BodyText, Mono } from '../../components/Text';
import { Vignette } from '../../components/Vignette';
import { palette, spacing } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { api } from '../../services/api';
import { useWeekPlan } from '../../stores/weekPlan';
import type { SeedMealKey } from '../../lib/assets';
import { SettingsHeader } from '../more/SettingsHeader';

export function SavedScreen() {
  const router = useRouter();
  const { press } = useHaptics();
  const savedRecipeIds = useWeekPlan((state) => state.savedRecipeIds);
  const { formFactor } = useLayoutMetrics();
  // Wide surfaces get a two-column shelf instead of settings-like full rows.
  const shelf = formFactor === 'expandedPortrait' || formFactor === 'expandedLandscape';
  const count = savedRecipeIds.length;

  const queries = useQueries({
    queries: savedRecipeIds.map((id) => ({
      queryKey: ['recipe', id],
      queryFn: () => api.getRecipeById(id),
      staleTime: 5 * 60 * 1000,
    })),
  });

  const isLoading = queries.some((q) => q.isLoading);
  const recipes = queries
    .map((q) => q.data)
    .filter((r): r is Recipe => r != null);

  const onOpenRecipe = (recipeId: string) => {
    press();
    router.push({ pathname: '/(modals)/recipe/[id]', params: { id: recipeId } });
  };

  return (
    <ScreenShell horizontalPadding={24} maxWidth="prose">
      <SettingsHeader
        kicker={count > 0 ? `${count} ${count === 1 ? 'recipe' : 'recipes'}` : 'saved recipes'}
        title="Saved"
        underlineWidth={140}
      />

      <View style={{ height: spacing.lg }} />

      {count === 0 ? (
        <View style={styles.emptyState}>
          <Mono size={10} bold color={palette.accentDeep}>
            NOTHING SAVED YET
          </Mono>
          <View style={{ height: spacing.sm }} />
          <BodyText size={14} color={palette.textSecondary} weight="medium" style={styles.emptyBody}>
            Tap the bookmark on any recipe to keep it here.
          </BodyText>
        </View>
      ) : isLoading ? (
        <View style={styles.loading}>
          <RingSpinner size={32} />
        </View>
      ) : (
        <View style={[styles.list, shelf ? styles.shelf : null]}>
          {recipes.map((recipe) => (
            <Pressable
              key={recipe.id}
              onPress={() => onOpenRecipe(recipe.id)}
              style={[styles.row, shelf ? styles.shelfCell : null]}
              accessibilityRole="button"
              accessibilityLabel={recipe.title}
            >
              <Vignette
                size={shelf ? 60 : 52}
                localKey={recipe.localImageKey as SeedMealKey | undefined}
                remoteUrl={recipe.heroImageUrl}
                blurhash={recipe.blurhash}
                imageStatus={recipe.imageStatus}
                title={recipe.title}
              />
              <View style={styles.rowText}>
                <BodyText size={shelf ? 15 : 14} weight="semi" color={palette.ink} numberOfLines={2}>
                  {recipe.title}
                </BodyText>
                <Mono size={10} color={palette.textSecondary} numberOfLines={1}>
                  {recipe.cuisine} · {recipe.timeMinutes} min
                </Mono>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  emptyState: {
    alignItems: 'center',
    paddingTop: spacing.xl,
  },
  emptyBody: {
    textAlign: 'center',
  },
  loading: {
    alignItems: 'center',
    paddingTop: spacing.xl,
  },
  list: {
    gap: spacing.sm,
  },
  shelf: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.sm,
  },
  shelfCell: {
    width: '48.5%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
});
