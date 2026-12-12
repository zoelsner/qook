import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Pressable,
  ScrollView,
  Share as RNShare,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import type {
  IngredientGroup,
  Ingredient,
  Recipe,
} from '@qook/shared';

import { FoodHeroImage } from '../../components/FoodHeroImage';
import { Vignette } from '../../components/Vignette';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { recipeDetailLayout, type RecipeDetailLayout } from '../../design/screenLayouts';
import { recipeShareText } from './shareRecipeText';
import { splitStepInstruction, stepAccessibilityLabel } from './stepPresentation';
import { currentDetailRecipe } from './currentDetailRecipe';
import { recipeCompletionAction } from './recipeCompletionAction';
import { BodyText, DisplayText, Mono } from '../../components/Text';
import { PolishedButton } from '../../components/PolishedButton';
import { BrushstrokeUnderline } from '../../components/BrushstrokeUnderline';
import { MenuRow } from '../../components/MenuRow';
import { ProteinChip } from '../../components/ProteinChip';
import { SquareCheckbox } from '../../components/SquareCheckbox';
import {
  PaintedDivider,
  IconPill,
  IconCookingSteam,
} from '../../components/painted';
import { X, Bookmark, Share, Minus, Plus, ChevronDown, ChevronRight, ArrowDown } from 'lucide-react-native';
import { fontFamily, palette, spacing, typeScale } from '../../design';
import { ENERGY_TIER_SUBTITLE } from '../../types/energy';
import { api } from '../../services/api';
import { recipeCompletion, adoptCompletedRecipe } from '../../services/completeRecipe';
import { useHaptics } from '../../hooks/useHaptics';
import { useWeekPlan } from '../../stores/weekPlan';
import { selectedDayServings } from '../../stores/dayPlanSelection';
import { useCookSession } from '../../stores/cookSession';
import { scaledIngredientQuantity } from '../../lib/scaleQuantity';
import { todayISO } from '../week/weekDates';
import type { SeedMealKey } from '../../lib/assets';
import { shouldPollRecipeArt } from '../../hooks/recipeArtState';

const glassAvailable = isLiquidGlassAvailable();

export interface RecipeDetailModalProps {
  recipeId: string;
}

export function RecipeDetailModal({ recipeId }: RecipeDetailModalProps) {
  const router = useRouter();
  const { tap, press, select } = useHaptics();
  const insets = useSafeAreaInsets();
  // Classify by the presented surface itself (a sheet can be narrower than
  // the window), never the sheet's width against the window's height. The
  // measured box is the flex:1 surface inside the top/left/right
  // SafeAreaView (nav + scroll + cook dock), so only the bottom inset still
  // applies; until it lays out, fall back to the window + insets. The
  // open-landscape page sheet measures ~652 pt, which still gets the
  // Ingredients | Moves spread (SPREAD_MIN_WIDTH).
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const measured = surface.width > 0 && surface.height > 0;
  const metrics = useLayoutMetrics({
    containerWidth: surface.width,
    containerHeight: surface.height,
    insets: measured ? { top: 0, left: 0, right: 0, bottom: insets.bottom } : undefined,
  });
  const queryClient = useQueryClient();
  const { data: fetchedRecipe, isLoading, refetch } = useQuery({
    queryKey: ['recipe', recipeId],
    queryFn: () => api.getRecipeById(recipeId),
    refetchOnMount: 'always',
    refetchInterval: (query) =>
      shouldPollRecipeArt(query.state.data) ? 2500 : false,
  });

  const completion = useSyncExternalStore(recipeCompletion.subscribe, () => recipeCompletion.get(recipeId));
  const recipe = useMemo(() => currentDetailRecipe(completion.recipe, fetchedRecipe), [completion.recipe, fetchedRecipe]);
  const completionAction = recipeCompletionAction(recipe ?? undefined, completion);
  const findFreshIdea = () => {
    press();
    // Open the existing discovery flow. Saved meals and portions stay intact.
    router.replace('/(eat)/energy');
  };
  const finishRecipe = () => {
    if (!recipe || completionAction === 'fresh-idea') return;
    void recipeCompletion.complete(recipe).then(full => {
      queryClient.setQueryData(['recipe', recipeId], full);
      queryClient.setQueryData(['recipe', full.id], full);
    }).catch(() => { /* The coordinator publishes the recovery guidance. */ });
  };
  useEffect(() => {
    if (recipe?.contentStatus === 'proposal' && !recipe.generationError && completion.status === 'idle') {
      void recipeCompletion.complete(recipe).then(full => queryClient.setQueryData(['recipe', recipeId], full)).catch(() => {});
    }
  }, [recipe, recipeId, completion.status, queryClient]);

  // Ensure art for any recipe the user actually opens (spotlight-first §1C):
  // 'pending' = never-requested proposal reaching detail; 'failed' = retry.
  // Duplicate fires are cheap server no-ops (pending|failed→generating lock).
  // Fire at most once per modal open — re-firing on every status observation
  // could loop paid retries on a permanently failing row. The delayed
  // invalidate refetches after the server has flipped the row to 'generating'
  // so the poll loop (gated by markRecipeArtRequested) restarts.
  const artFiredFor = useRef<string | null>(null);
  useEffect(() => {
    if (!recipe || artFiredFor.current === recipe.id) return;
    if (recipe.imageStatus === 'pending' || recipe.imageStatus === 'failed') {
      artFiredFor.current = recipe.id;
      void api.requestRecipeImage(recipe.id);
      const t = setTimeout(
        () => queryClient.invalidateQueries({ queryKey: ['recipe', recipeId] }),
        1500,
      );
      return () => clearTimeout(t);
    }
  }, [recipe, recipeId, queryClient]);

  useEffect(() => {
    // Also repair persisted proposals from earlier sessions when their full
    // recipe is opened; this never changes the chosen day or selected pick.
    if (recipe?.contentStatus === 'full') adoptCompletedRecipe(recipeId, recipe);
  }, [recipe, recipeId]);

  const savedRecipeIds = useWeekPlan((s) => s.savedRecipeIds);
  const toggleSavedRecipe = useWeekPlan((s) => s.toggleSavedRecipe);
  const effectiveRecipeId = recipe?.id ?? recipeId;
  const saved = savedRecipeIds.includes(effectiveRecipeId);

  // Checklist + serving override live in the persisted cook session so they
  // survive closing the modal mid-cook.
  const cookState = useCookSession((s) => s.byRecipe[effectiveRecipeId]);
  const toggleChecked = useCookSession((s) => s.toggleChecked);
  const setServings = useCookSession((s) => s.setServings);
  const checkedIds = cookState?.checked ?? EMPTY_CHECKED;

  const appendRecipeAndSelect = useWeekPlan((s) => s.appendRecipeAndSelect);
  const stageRecipeForShop = useWeekPlan((s) => s.stageRecipeForShop);
  const todayPlan = useWeekPlan((s) => s.plan[todayISO()]);
  const isTodaysPick = todayPlan?.recipes?.[todayPlan.pickIndex ?? 0]?.id === effectiveRecipeId;
  const servings = selectedDayServings(todayPlan, effectiveRecipeId) ?? cookState?.servings ?? recipe?.servings ?? 2;
  const setDayServings = useWeekPlan((s) => s.setDayServings);

  const close = () => {
    tap();
    router.back();
  };

  const onCookTonight = () => {
    if (!recipe) return;
    press();
    appendRecipeAndSelect(todayISO(), recipe, servings);
    router.replace('/(tabs)/tonight');
  };

  const onShare = async () => {
    if (!recipe) return;
    tap();
    try {
      await RNShare.share({
        title: recipe.title,
        message: recipeShareText(recipe),
      });
    } catch {
      /* user dismissed the share sheet */
    }
  };

  const onAddAllToList = () => {
    if (!recipe) return;
    press();
    stageRecipeForShop(recipe, servings);
    router.dismissTo('/(tabs)/shop');
  };

  const detailLayout = recipe
    ? recipeDetailLayout(metrics, recipe.contentStatus === 'proposal')
    : null;

  // Already tonight's pick: the dock stops restating status. Single-column
  // postures get a live "Jump to Step 1"; the cookbook spread already shows
  // Step 1 on the right page, so its dock goes away entirely.
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [methodY, setMethodY] = useState<number | null>(null);
  const jumpToMethod = () => {
    if (methodY == null) return;
    tap();
    scrollRef.current?.scrollTo({ y: methodY, animated: true });
  };
  const hasSteps = (recipe?.steps.length ?? 0) > 0;
  const showCookDock =
    recipe != null &&
    recipe.contentStatus !== 'proposal' &&
    (!isTodaysPick || (!detailLayout?.split && hasSteps));

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={styles.root}
    >
      <View
        style={styles.surface}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSurface((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }}
      >
        <View style={styles.heroNav} pointerEvents="box-none">
          <View style={styles.heroNavInner}>
            <HeroPill onPress={close} accessibilityLabel="Close">
              <X size={16} color={palette.ink} strokeWidth={2.2} />
            </HeroPill>
            {isTodaysPick ? (
              <View style={styles.tonightBadgeWrap} pointerEvents="none">
                <View
                  style={styles.tonightBadge}
                  accessible
                  accessibilityLabel="Cooking tonight"
                >
                  <View style={styles.tonightBadgeDot} />
                  <Mono size={10} bold color={palette.ink}>
                    TONIGHT
                  </Mono>
                </View>
              </View>
            ) : null}
            <View style={styles.heroNavRight}>
              <HeroPill
                onPress={() => {
                  press();
                  toggleSavedRecipe(effectiveRecipeId);
                }}
                accessibilityLabel={saved ? 'Unsave recipe' : 'Save recipe'}
              >
                <Bookmark
                  size={16}
                  color={palette.ink}
                  fill={saved ? palette.ink : 'transparent'}
                  strokeWidth={1.8}
                />
              </HeroPill>
              <HeroPill onPress={onShare} accessibilityLabel="Share recipe">
                <Share size={16} color={palette.ink} strokeWidth={1.8} />
              </HeroPill>
            </View>
          </View>
        </View>
        <ScrollView
          ref={scrollRef}
          style={styles.recipeScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            // With no dock below, the scroll content clears the home indicator itself.
            paddingBottom: spacing.lg + (showCookDock ? 0 : insets.bottom),
          }}
        >
          {isLoading && !recipe ? (
            <LoadingState />
          ) : !recipe ? (
            <View style={styles.section}>
              <BodyText>Couldn’t load this recipe. Check your connection and try again.</BodyText>
              <PolishedButton label="Try again" onPress={() => { void refetch(); }} />
            </View>
          ) : (
            <RecipeBody
              completionPanel={recipe.contentStatus === 'proposal' ? (
                <View style={styles.completionPanel} accessibilityLiveRegion="polite">
                  <BodyText size={16} weight="semi">
                    {completion.status === 'pending' ? 'Finishing your recipe…' : completionAction === 'fresh-idea' ? 'This dinner idea can’t be finished' : 'This recipe is unfinished'}
                  </BodyText>
                  <BodyText size={14}>
                    {completion.status === 'pending' ? 'You can close this page and come back when it’s ready.' : completionAction === 'fresh-idea' ? 'Choose a fresh dinner idea to continue. Your saved meals will stay in your plan.' : completion.message ?? (recipe.generationError ? 'We couldn’t finish it. Check your connection and try again.' : 'Finish the recipe to see ingredients and cooking instructions.')}
                  </BodyText>
                  {completionAction === 'fresh-idea' ? (
                    <PolishedButton label="Find a fresh idea" onPress={findFreshIdea} />
                  ) : completionAction === 'retry' ? (
                    <PolishedButton label="Retry recipe" onPress={finishRecipe} />
                  ) : null}
                </View>
              ) : undefined}
              recipe={recipe}
              checkedIds={checkedIds}
              servings={servings}
              onServingsChange={(n) => {
                select();
                setServings(effectiveRecipeId, n);
                if (isTodaysPick) setDayServings(todayISO(), n);
              }}
              onToggleIngredient={(id) => {
                select();
                toggleChecked(effectiveRecipeId, id);
              }}
              onAddAll={onAddAllToList}
              layout={detailLayout!}
              onMethodLayout={setMethodY}
            />
          )}
        </ScrollView>


        {showCookDock ? (
          <CookDock
            centered={metrics.formFactor !== 'compact' || Boolean(detailLayout?.split)}
            bottomInset={insets.bottom}
            mode={isTodaysPick ? 'jump' : 'cook'}
            onPress={isTodaysPick ? jumpToMethod : onCookTonight}
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function RecipeBody({
  completionPanel,
  recipe,
  checkedIds,
  servings,
  onServingsChange,
  onToggleIngredient,
  onAddAll,
  layout,
  onMethodLayout,
}: {
  completionPanel?: React.ReactNode;
  recipe: Recipe;
  checkedIds: Record<string, boolean>;
  servings: number;
  onServingsChange: (n: number) => void;
  onToggleIngredient: (id: string) => void;
  onAddAll: () => void;
  layout: RecipeDetailLayout;
  onMethodLayout?: (y: number) => void;
}) {
  const [timelineOpen, setTimelineOpen] = useState(false);
  const ingredientCount = recipe.contentStatus === 'proposal' ? recipe.proposalIngredients?.length ?? 0 : recipe.ingredients.reduce(
    (acc, group) => acc + group.items.length,
    0
  );
  const factor = recipe.servings > 0 ? servings / recipe.servings : 1;

  const heroBlock = (
    <>
      <View style={[styles.hero, { height: layout.heroHeight }]}>
        {recipe.imageStatus === 'failed' ? (
          <View style={[styles.heroImage, styles.heroLetter, { height: layout.heroHeight }]}>
            <DisplayText size={140} color={palette.accentDeep}>
              {(recipe.title.trim().charAt(0) || '·').toUpperCase()}
            </DisplayText>
          </View>
        ) : (
          <FoodHeroImage
            localKey={recipe.localImageKey as SeedMealKey | undefined}
            remoteUrl={recipe.heroImageUrl}
            blurhash={recipe.blurhash}
            height={layout.heroHeight}
            cornerRadius={0}
            style={[styles.heroImage, { height: layout.heroHeight }]}
          />
        )}
        {recipe.imageStatus === 'pending' || recipe.imageStatus === 'generating' ? (
          <PaintingCaption />
        ) : null}
      </View>
    </>
  );

  const titleBlock = (
    <>
      <View style={styles.titleBlock}>
        <Mono size={10} bold color={palette.accentDeep}>
          {ENERGY_TIER_SUBTITLE[recipe.tier].toUpperCase()} · {recipe.cuisine.toUpperCase()}
        </Mono>
        <View style={styles.titleRow}>
          <View style={styles.titleCol}>
            <DisplayText
              size={layout.titleSize}
              style={[styles.title, { lineHeight: layout.titleSize + 4 }]}
            >
              {recipe.title}
            </DisplayText>
            <BrushstrokeUnderline
              width={layout.titleUnderline}
              color={palette.accent}
              strokeWidth={2.6}
              style={styles.titleUnderline}
            />
          </View>
          {recipe.nutritionalEstimate?.proteinG != null ? (
            <ProteinChip proteinG={recipe.nutritionalEstimate.proteinG} size="md" />
          ) : null}
        </View>
      </View>
    </>
  );

  const stats = (
    <>
      <View style={[styles.statsSection, layout.compactSectionGap ? styles.compactGap : null]}>
        <MenuRow label="Estimated time" value={`${recipe.timeMinutes} min`} />
        <ServesStepperRow servings={servings} onChange={onServingsChange} />
        <MenuRow label="Ingredients" value={String(ingredientCount)} />
        {recipe.nutritionalEstimate?.proteinG != null ? (
          <BodyText size={12} color={palette.textSecondary}>
            Protein is an estimate per serving.
          </BodyText>
        ) : null}
      </View>
    </>
  );

  const ingredients = (
    <>
      {recipe.contentStatus !== 'proposal' ? (
      <View style={[styles.section, layout.compactSectionGap ? styles.compactGap : null]}>
        <View style={styles.sectionHeaderRow}>
          <Mono size={10} bold color={palette.accentDeep}>
            ingredients
          </Mono>
          <Pressable
            hitSlop={6}
            onPress={onAddAll}
            accessibilityRole="button"
            accessibilityLabel={`Add all to list for ${servings} servings`}
          >
            <BodyText
              size={12}
              weight="semi"
              color={palette.primary}
              style={styles.sectionAction}
            >
              Add all to list
            </BodyText>
          </Pressable>
        </View>
        <View style={layout.ingredientColumns === 2 ? styles.ingredientGrid : null}>
          {recipe.ingredients.flatMap((group, gIdx) =>
            group.items.map((ing, iIdx) => {
              const rowId = rowKeyFor(group, ing, gIdx, iIdx);
              return (
                <IngredientRow
                  key={rowId}
                  half={layout.ingredientColumns === 2}
                  id={rowId}
                  ingredient={ing}
                  factor={factor}
                  checked={!!checkedIds[rowId]}
                  onToggle={onToggleIngredient}
                />
              );
            })
          )}
        </View>
      </View>

      ) : null}
    </>
  );

  const method = (
    <>
      {recipe.steps.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Mono size={10} bold color={palette.accentDeep}>
              the moves
            </Mono>
            <Mono size={10} color={palette.textSecondary}>
              {recipe.steps.length} sections · {recipe.timeMinutes} min
            </Mono>
          </View>
          <View style={{ height: spacing.sm }} />
          {factor !== 1 ? (
            <BodyText size={14} color={palette.textSecondary} style={{ marginBottom: spacing.sm }}>
              Ingredient amounts above serve {servings}. The method and timing below are for the original {recipe.servings} servings; use the amounts above and adjust your pan size as needed.
            </BodyText>
          ) : null}
          {recipe.steps.map((section, idx) => (
            <View
              key={`${section.title}-${idx}`}
              style={[styles.stepSection, idx > 0 ? { marginTop: spacing.md } : null]}
            >
              <View style={styles.stepHeaderRow}>
                <DisplayText size={22} color={palette.accent} style={styles.moveNumeral}>
                  {String(idx + 1).padStart(2, '0')}
                </DisplayText>
                <DisplayText size={20} style={styles.stepTitle} accessibilityRole="header">
                  {section.title}
                </DisplayText>
                {section.steps.length === 1 && section.steps[0].durationMin ? (
                  <Mono size={11} color={palette.textSecondary}>
                    ~{section.steps[0].durationMin} min
                  </Mono>
                ) : null}
              </View>
              <View style={{ height: spacing.xs }} />
              <BodyText size={13} color={palette.textSecondary}>
                {section.objective}
              </BodyText>
              <View style={{ height: spacing.sm }} />
              {section.steps.map((step, si) => {
                const number = recipe.steps.slice(0, idx).reduce((count, part) => count + part.steps.length, 0) + si + 1;
                const { lead, rest } = splitStepInstruction(step.instruction);
                return (
                  <View key={si} style={styles.substepRow} accessible
                    accessibilityLabel={stepAccessibilityLabel(number, step.instruction, step.durationMin)}>
                    {section.steps.length > 1 ? (
                      <View style={styles.substepHeader}>
                        <Mono size={11} bold color={palette.accentDeep}>Step {number}</Mono>
                        {step.durationMin ? (
                          <Mono size={11} color={palette.textSecondary}>~{step.durationMin} min</Mono>
                        ) : null}
                      </View>
                    ) : null}
                    {lead ? <BodyText size={16} weight="semi" color={palette.ink}>{lead}</BodyText> : null}
                    {rest ? <BodyText size={16} color={palette.ink}>{rest}</BodyText> : null}
                  </View>
                );
              })}
              {idx < recipe.steps.length - 1 ? (
                <View style={{ marginTop: spacing.sm }}>
                  <PaintedDivider />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {recipe.timeline.length > 0 ? (
        <View style={styles.section}>
          <Pressable
            onPress={() => setTimelineOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: timelineOpen }}
            hitSlop={6}
            style={styles.timelineToggle}
          >
            {timelineOpen ? (
              <ChevronDown size={14} color={palette.primary} strokeWidth={2.2} />
            ) : (
              <ChevronRight size={14} color={palette.primary} strokeWidth={2.2} />
            )}
            <BodyText size={13} weight="semi" color={palette.primary}>
              {timelineOpen ? 'Hide cooking timeline' : 'Show cooking timeline'}
            </BodyText>
          </Pressable>
          {timelineOpen ? (
          <View style={{ marginTop: spacing.sm }}>
            {recipe.timeline.map((item, idx) => (
              <View key={idx} style={styles.timelineRow}>
                <View style={styles.timelineTick}>
                  <Mono size={11} bold color={palette.primary}>
                    {String(Math.floor(item.atMin)).padStart(2, '0')}:00
                  </Mono>
                </View>
                <View style={styles.timelineBody}>
                  <BodyText size={14} color={palette.ink}>
                    {item.instruction}
                  </BodyText>
                  <Mono size={9} color={palette.textTertiary}>
                    {item.sectionTitle}
                  </Mono>
                </View>
              </View>
            ))}
          </View>
          ) : null}
        </View>
      ) : null}

      {recipe.notes ? (
        <View style={[styles.section, { marginTop: spacing.lg }]}>
          <Mono size={10} bold color={palette.accentDeep}>
            notes
          </Mono>
          <View style={{ height: spacing.xs }} />
          <BodyText size={14} color={palette.textSecondary} weight="medium">
            {recipe.notes}
          </BodyText>
        </View>
      ) : null}
    </>
  );

  // Expanded surfaces swap the full-bleed hero for a compact dish header
  // (plate + title side by side) so the ingredients start above the fold.
  const dishHeader = layout.compactHeader ? (
    <View style={styles.dishHeader}>
      <Vignette
        size={152}
        localKey={recipe.localImageKey as SeedMealKey | undefined}
        remoteUrl={recipe.heroImageUrl}
        blurhash={recipe.blurhash}
        imageStatus={recipe.imageStatus}
        title={recipe.title}
      />
      <View style={styles.dishHeaderTitle}>{titleBlock}</View>
    </View>
  ) : (
    <>
      {heroBlock}
      {titleBlock}
    </>
  );

  if (layout.split) {
    // Duo open landscape: a cookbook spread inside the ONE outer ScrollView —
    // dish, servings and ingredients on the left page, the method on the right.
    return (
      <View style={styles.spread}>
        <View style={{ width: layout.leftPage }}>
          {dishHeader}
          {stats}
          {completionPanel}
          {ingredients}
        </View>
        <View style={[styles.spreadSpine, { marginHorizontal: layout.spineGap / 2 }]} />
        <View style={{ width: layout.rightPage }}>{method}</View>
      </View>
    );
  }

  return (
    <View>
      {dishHeader}
      {stats}
      {completionPanel}
      {ingredients}
      <View
        style={layout.compactHeader ? styles.readableColumn : null}
        onLayout={(e) => onMethodLayout?.(Math.round(e.nativeEvent.layout.y))}
      >
        {method}
      </View>
    </View>
  );
}

function IngredientRow({
  id,
  ingredient,
  factor,
  checked,
  onToggle,
  half = false,
}: {
  id: string;
  ingredient: Ingredient;
  factor: number;
  checked: boolean;
  onToggle: (id: string) => void;
  half?: boolean;
}) {
  const quantity = scaledIngredientQuantity(ingredient, factor);
  return (
    <Pressable
      onPress={() => onToggle(id)}
      style={({ pressed }) => [
        styles.ingredientRow,
        half ? styles.ingredientRowHalf : null,
        pressed ? { opacity: 0.78 } : null,
      ]}
    >
      <SquareCheckbox checked={checked} size={22} />
      <View style={styles.ingredientName}>
        <BodyText
          size={16}
          weight="semi"
          color={checked ? palette.textSecondary : palette.ink}
          style={checked ? { textDecorationLine: 'line-through' } : undefined}
        >
          {ingredient.item}
        </BodyText>
        {ingredient.notes?.trim() ? (
          <BodyText size={13} color={palette.textSecondary}>
            {ingredient.notes}
          </BodyText>
        ) : null}
      </View>
      {quantity ? (
        <Mono size={12} color={palette.textSecondary} style={styles.ingredientQty}>
          {quantity}
        </Mono>
      ) : null}
    </Pressable>
  );
}

// "Serves ····· − 4 +" — the stats row doubles as the scaling calculator.
// Scaling multiplies every parsed ingredient quantity; prose steps keep the
// original amounts (known limit).
const MIN_SERVINGS = 1;
const MAX_SERVINGS = 12;

function ServesStepperRow({
  servings,
  onChange,
}: {
  servings: number;
  onChange: (n: number) => void;
}) {
  return (
    <View style={styles.servesRow}>
      <BodyText size={15} weight="medium" color={palette.ink}>
        Serves
      </BodyText>
      <Text style={styles.servesLeader} numberOfLines={1} ellipsizeMode="clip">
        {'·'.repeat(80)}
      </Text>
      <View style={styles.stepper}>
        <Pressable
          hitSlop={8}
          disabled={servings <= MIN_SERVINGS}
          onPress={() => onChange(servings - 1)}
          accessibilityLabel="Fewer servings"
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.stepperBtn,
            servings <= MIN_SERVINGS ? { opacity: 0.3 } : null,
            pressed ? { opacity: 0.6 } : null,
          ]}
        >
          <Minus size={13} color={palette.primary} strokeWidth={2.6} />
        </Pressable>
        <Mono size={13} bold color={palette.ink} style={styles.stepperValue}>
          {String(servings)}
        </Mono>
        <Pressable
          hitSlop={8}
          disabled={servings >= MAX_SERVINGS}
          onPress={() => onChange(servings + 1)}
          accessibilityLabel="More servings"
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.stepperBtn,
            servings >= MAX_SERVINGS ? { opacity: 0.3 } : null,
            pressed ? { opacity: 0.6 } : null,
          ]}
        >
          <Plus size={13} color={palette.primary} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}

function LoadingState() {
  return (
    <View style={{ paddingTop: spacing.xxl * 2, paddingHorizontal: spacing.lg }}>
      <Mono>loading recipe</Mono>
    </View>
  );
}

// Quiet caption over the hero placeholder while art is generating (4-9s).
// Lives inside styles.hero, a ScrollView descendant far from the heroNav
// SafeAreaView where the GlassView hero pills render (see HeroPill note
// below) — it is not an ancestor of any GlassView, so animating its opacity
// is safe. Only the Text pulses, never a View wrapper, per the same rule.
function PaintingCaption() {
  const opacity = useSharedValue(0.4);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [opacity]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View style={styles.paintingCaptionWrap} pointerEvents="none">
      <Animated.Text style={[styles.paintingCaptionText, pulseStyle]}>
        Painting your plate…
      </Animated.Text>
    </View>
  );
}

// Clear glass circle for the hero-nav pills (close / save / share) when
// Liquid Glass is available; falls back to the cream IconPill otherwise.
// GlassView renders as an absolute-fill sibling *under* the Pressable inside
// a rounded, overflow-hidden wrapper — it must never be an ancestor of the
// touch target (expo-glass-effect renders as a UIVisualEffectView) and must
// never receive an opacity/animation (breaks glass rendering).
function HeroPill({
  children,
  onPress,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (!glassAvailable) {
    return (
      <IconPill onPress={onPress} accessibilityLabel={accessibilityLabel}>
        {children}
      </IconPill>
    );
  }
  return (
    <View style={styles.glassHeroPillWrap}>
      <GlassView
        glassEffectStyle="regular"
        tintColor="rgba(255, 252, 246, 0.16)"
        isInteractive
        style={StyleSheet.absoluteFill}
      />
      <Pressable
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        hitSlop={6}
        style={({ pressed }) => [
          styles.glassHeroPillPressable,
          pressed ? { transform: [{ scale: 0.94 }] } : null,
        ]}
      >
        {children}
      </Pressable>
    </View>
  );
}

function CookDock({
  bottomInset,
  mode,
  onPress,
  centered = false,
}: {
  bottomInset: number;
  mode: 'cook' | 'jump';
  onPress: () => void;
  centered?: boolean;
}) {
  const label = mode === 'jump' ? 'Jump to Step 1' : 'Cook tonight';
  return (
    <View
      style={[
        styles.cookDock,
        centered ? styles.cookDockCentered : null,
        { paddingBottom: Math.max(bottomInset, spacing.sm) + spacing.sm },
      ]}
    >
      {glassAvailable ? (
        <GlassCookButton mode={mode} label={label} onPress={onPress} />
      ) : (
        <PolishedButton
          label={label}
          tone="forest"
          onPress={onPress}
          leadingIcon={mode === 'cook' ? <IconCookingSteam /> : undefined}
          trailingIcon={
            mode === 'jump' ? <ArrowDown size={14} color={palette.surface} strokeWidth={2.2} /> : undefined
          }
          style={styles.cookCta}
        />
      )}
    </View>
  );
}

// Prominent tinted glass CTA — Apple's "prominent" glass is a near-opaque
// tint so the primary action doesn't wash out over the scrolling recipe
// body. Same sibling structure as HeroPill: GlassView absolute-fill under
// the Pressable, wrapper carries the rounding + overflow hidden. Never put
// opacity on the GlassView (or an ancestor of it) — it breaks glass rendering.
function GlassCookButton({
  mode,
  label,
  onPress,
}: {
  mode: 'cook' | 'jump';
  label: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.cookCtaGlassWrap}>
      <GlassView
        glassEffectStyle="regular"
        tintColor={mode === 'jump' ? 'rgba(42, 58, 38, 0.85)' : 'rgba(195, 106, 72, 0.85)'}
        isInteractive
        style={StyleSheet.absoluteFill}
      />
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.cookCtaGlassPressable,
          pressed ? { transform: [{ scale: 0.985 }] } : null,
        ]}
      >
        {mode === 'cook' ? (
          <View style={styles.slot}>
            <IconCookingSteam />
          </View>
        ) : null}
        <BodyText
          weight="semi"
          size={typeScale.bodyLG}
          color={palette.surface}
          style={styles.cookCtaGlassLabel}
        >
          {label}
        </BodyText>
        {mode === 'jump' ? (
          <View style={styles.slot}>
            <ArrowDown size={14} color={palette.surface} strokeWidth={2.2} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

function rowKeyFor(group: IngredientGroup, ing: Ingredient, gIdx: number, iIdx: number): string {
  return `${group.role}-${gIdx}-${iIdx}-${ing.item}`;
}

const EMPTY_CHECKED: Record<string, boolean> = {};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  surface: { flex: 1 },
  recipeScroll: { flex: 1 },
  completionPanel: { margin: spacing.lg, gap: spacing.sm },
  hero: {
    width: '100%',
  },
  dishHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: 24,
    marginTop: spacing.sm,
  },
  // titleBlock brings its own 24 pt gutter for the full-bleed layout.
  dishHeaderTitle: {
    flex: 1,
    marginLeft: -24,
    marginTop: -spacing.md,
  },
  ingredientGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  ingredientRowHalf: {
    width: '48%',
  },
  readableColumn: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  spread: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  spreadSpine: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginTop: spacing.lg,
    backgroundColor: palette.statRuleColor,
  },
  heroImage: {
    width: '100%',
  },
  heroLetter: {
    backgroundColor: palette.well,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paintingCaptionWrap: {
    position: 'absolute',
    bottom: spacing.lg,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  paintingCaptionText: {
    fontFamily: fontFamily.monoRegular,
    fontSize: typeScale.monoSM,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: palette.textSecondary,
  },
  heroNav: { backgroundColor: palette.background, paddingBottom: spacing.sm },
  heroNavInner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: spacing.sm,
  },
  heroNavRight: {
    flexDirection: 'row',
    gap: 10,
  },
  // Centered over the nav row, independent of the uneven pill clusters.
  tonightBadgeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: spacing.sm,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tonightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: palette.well,
  },
  tonightBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.accent,
  },
  glassHeroPillWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
  },
  glassHeroPillPressable: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    // Kicker sits below the hero, not over it: 10px accent mono is unreadable on art.
    marginTop: spacing.md,
    paddingHorizontal: 24,
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  titleCol: {
    flex: 1,
  },
  title: {
    letterSpacing: -1,
  },
  titleUnderline: {
    marginTop: 4,
  },
  statsSection: {
    marginTop: spacing.lg,
    paddingHorizontal: 24,
  },
  section: {
    marginTop: spacing.lg,
    paddingHorizontal: 24,
  },
  compactGap: {
    marginTop: spacing.sm + 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingHorizontal: 4,
    marginBottom: 12,
  },
  sectionAction: {
    fontStyle: 'italic',
  },
  ingredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.ingredientRowBorder,
  },
  ingredientName: {
    flex: 1,
    letterSpacing: -0.15,
    lineHeight: 20,
  },
  // Cap long descriptive quantities ("2, sliced into 1-inch strips") at half
  // the row and wrap them right-aligned — otherwise they crush the name
  // column into breaking mid-word.
  ingredientQty: {
    letterSpacing: 1.2,
    flexShrink: 1,
    maxWidth: '50%',
    textAlign: 'right',
  },
  servesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  servesLeader: {
    flex: 1,
    marginHorizontal: 8,
    fontSize: 13,
    letterSpacing: 3,
    color: palette.statRuleColor,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.4,
    borderColor: 'rgba(42, 58, 38, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    minWidth: 26,
    textAlign: 'center',
    letterSpacing: 1,
  },
  stepSection: {},
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepTitle: {
    flex: 1,
    lineHeight: 22,
  },
  moveNumeral: {
    letterSpacing: -0.5,
    lineHeight: 24,
  },
  substepRow: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  substepHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  timelineToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 4,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.ingredientRowBorder,
  },
  timelineTick: {
    width: 56,
  },
  timelineBody: { flex: 1 },
  cookDock: {
    paddingHorizontal: 12,
    paddingTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cookDockCentered: {
    width: '100%',
    maxWidth: 440 + 24,
    alignSelf: 'center',
  },
  cookCta: {
    flex: 1,
  },
  cookCtaGlassWrap: {
    flex: 1,
    height: 54,
    borderRadius: 14,
    overflow: 'hidden',
  },
  cookCtaGlassPressable: {
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    gap: 10,
  },
  cookCtaGlassLabel: {
    letterSpacing: 0.1,
    textAlign: 'center',
  },
  slot: {
    flexShrink: 0,
  },
});
