import { useToday } from '../../hooks/useToday';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { tonightLayout, type TonightLayout } from '../../design/screenLayouts';
import React, { useEffect, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Recipe } from '@qook/shared';

import { ScreenShell } from '../../components/ScreenShell';
import { BrushstrokeUnderline } from '../../components/BrushstrokeUnderline';
import { Vignette } from '../../components/Vignette';
import { MenuRow } from '../../components/MenuRow';
import { ProteinChip } from '../../components/ProteinChip';
import { BodyText, DisplayText, Mono, ItalicText } from '../../components/Text';
import { PolishedButton } from '../../components/PolishedButton';
import { ArrowRight, ChevronRight } from 'lucide-react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { palette, spacing, fontFamily } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useRecipeArt } from '../../hooks/useRecipeArt';
import { hasRequestedRecipeArt, isRecipeArtMissing } from '../../hooks/recipeArtState';
import { api } from '../../services/api';
import { recipeCompletion } from '../../services/completeRecipe';
import { IDLE_COMPLETION } from '../recipe/completionCoordinator';
import { getRecipeReadiness } from '../recipe/recipeReadiness';
import {
  useWeekPlan,
  activePickFor,
  recentSelectedDays,
  type DayPlan,
} from '../../stores/weekPlan';
import { useGenerationSession } from '../../stores/generationSession';
import { usePrefs } from '../../stores/prefs';
import {
  upcomingDays,
  formatDayShort,
  type ISODate,
} from '../week/weekDates';
import type { SeedMealKey } from '../../lib/assets';

export function TonightScreen() {
  const router = useRouter();
  const { press, select } = useHaptics();
  const plan = useWeekPlan((s) => s.plan);
  const hasHydrated = useWeekPlan((s) => s.hasHydrated);
  const setPickIndex = useWeekPlan((s) => s.setPickIndex);
  const startGeneration = useGenerationSession((s) => s.start);
  const defaultTier = usePrefs((s) => s.defaultTier);

  const today = useToday();
  const metrics = useLayoutMetrics();
  const todayPlan = plan[today];
  const todayPick = activePickFor(todayPlan);
  // Wide open-landscape spreads show the full upcoming week in a vertical list;
  // compact and portrait layouts keep a tight 3-day preview strip.
  const upcoming = upcomingDays(
    metrics.formFactor === 'expandedLandscape' ? 7 : 4,
    today,
  ).slice(1);
  const recent = recentSelectedDays(plan, today, 5);
  const pickIndex = todayPlan?.pickIndex ?? 0;
  const recipes = todayPlan?.recipes ?? [];
  const morePicks = recipes
    .map((r, i) => ({ recipe: r, idx: i }))
    .filter(({ idx }) => idx !== pickIndex);
  const anyUpcoming = upcoming.some(
    (d) => plan[d]?.energy || (plan[d]?.recipes?.length ?? 0) > 0,
  );
  const hasSecondary = morePicks.length > 0 || anyUpcoming || recent.length > 0;
  const layout = tonightLayout(metrics, { hasSecondary });

  const onFindDinner = () => {
    press();
    if (defaultTier) {
      startGeneration(defaultTier);
      router.push('/(eat)/context');
      return;
    }
    router.push('/(eat)/energy');
  };

  const onOpenRecipe = (recipeId: string) => {
    press();
    router.push({ pathname: '/(modals)/recipe/[id]', params: { id: recipeId } });
  };

  const onSpotlight = (idx: number) => {
    select();
    setPickIndex(today, idx);
  };

  const onOpenWeek = () => {
    press();
    router.push('/(tabs)/week');
  };

  // Don't render anything state-dependent until AsyncStorage hydration completes
  // to avoid an empty-state flash on cold launch when a pick already exists.
  if (!hasHydrated) {
    return <ScreenShell tabScreen horizontalPadding={24} />;
  }

  // Balance the two pages in Duo open landscape: when swaps or upcoming meals
  // already occupy the right page, move cooking history under the hero on the
  // left so the right page doesn't outrun the left by hundreds of points.
  const recentOnLeft = layout.split && (morePicks.length > 0 || anyUpcoming);

  const hero = (
    <>
      <TonightHeader
        today={today}
        hasPick={Boolean(todayPick)}
        pickIndex={pickIndex}
        totalPicks={recipes.length}
        layout={layout}
        showMasthead={!layout.split}
      />

      {todayPick ? (
        <HeroPopulated
          pick={todayPick}
          onOpen={() => onOpenRecipe(todayPick.id)}
          layout={layout}
        />
      ) : (
        <HeroEmpty onFind={onFindDinner} />
      )}

      {recentOnLeft ? (
        <RecentCooks days={recent} plan={plan} onOpenRecipe={onOpenRecipe} />
      ) : null}
    </>
  );

  const secondary = (
    <>
      {morePicks.length > 0 ? (
        <MorePicks
          picks={morePicks}
          onSpotlight={onSpotlight}
          onOpenRecipe={onOpenRecipe}
          columns={layout.morePicksColumns}
          // The right pane starts at the top of the spread — no lead-in gap.
          flush={layout.split}
        />
      ) : null}

      <UpcomingStrip
        days={upcoming}
        plan={plan}
        onOpenRecipe={onOpenRecipe}
        onOpenWeek={onOpenWeek}
        columns={layout.upcomingColumns}
        flush={layout.split && morePicks.length === 0}
      />

      {recentOnLeft ? null : (
        <RecentCooks
          days={recent}
          plan={plan}
          onOpenRecipe={onOpenRecipe}
          flush={layout.split && morePicks.length === 0 && !anyUpcoming}
        />
      )}
    </>
  );

  return (
    <ScreenShell
      tabScreen
      horizontalPadding={24}
      maxWidth={!layout.split && metrics.formFactor === 'expandedLandscape' ? 'prose' : 'none'}
    >
      {layout.split ? (
        // Duo open landscape: shared full-width masthead over a two-page
        // spread around the physical fold so both pages share one top baseline.
        <>
          <TonightMasthead today={today} />
          <View style={{ height: spacing.lg }} />
          <View style={styles.spread}>
            <View style={{ width: layout.heroColumnWidth }}>{hero}</View>
            <View style={styles.spine}>
              <View style={styles.spineRule} />
            </View>
            <View style={{ width: layout.sideColumnWidth }}>{secondary}</View>
          </View>
        </>
      ) : (
        <>
          {hero}
          {secondary}
        </>
      )}
    </ScreenShell>
  );
}

function TonightMasthead({ today }: { today: ISODate }) {
  const { weekday, month, day } = formatDayShort(today);
  return (
    <View>
      <View style={styles.masthead}>
        <DisplayText size={20} color={palette.ink}>qook</DisplayText>
        <Mono size={10} color={palette.textSecondary}>
          {weekday} · {month} {day}
        </Mono>
      </View>
      <View style={styles.mastheadRule} />
    </View>
  );
}

function TonightHeader({
  today,
  hasPick,
  pickIndex,
  totalPicks,
  layout,
  showMasthead,
}: {
  today: ISODate;
  hasPick: boolean;
  pickIndex: number;
  totalPicks: number;
  layout: TonightLayout;
  showMasthead: boolean;
}) {
  const subtitle =
    totalPicks > 1
      ? `SPOTLIGHT ${pickIndex + 1}/${totalPicks} READY`
      : totalPicks === 1
        ? 'READY TO COOK'
        : 'NOTHING YET';
  if (!showMasthead && hasPick) {
    return null;
  }
  return (
    <View style={styles.headerBlock}>
      {showMasthead ? <TonightMasthead today={today} /> : null}
      {/* When a pick exists, the recipe title becomes the screen's headline
          (see HeroPopulated) — the static "Tonight" title/kicker/brushstroke
          only render here for the no-pick/empty state. */}
      {hasPick ? null : (
        <>
          {showMasthead ? <View style={{ height: spacing.md }} /> : null}
          <View style={styles.kickerRow}>
            <Mono size={10} bold color={palette.accentDeep}>
              TONIGHT
            </Mono>
            <View style={styles.kickerDot} />
            <Mono size={10} color={palette.textSecondary}>
              {subtitle}
            </Mono>
          </View>
          <View style={{ height: 4 }} />
          <View style={styles.titleWrap}>
            <DisplayText size={44} color={palette.primary} style={styles.brandTitle}>
              Tonight
            </DisplayText>
            <BrushstrokeUnderline
              width={layout.brandUnderline}
              color={palette.accent}
              strokeWidth={2.6}
              style={styles.brandUnderline}
            />
          </View>
        </>
      )}
      <View
        style={{
          height: hasPick
            ? layout.compactSpacing
              ? spacing.sm + 4
              : layout.morePicksColumns === 2
                ? spacing.md
                : spacing.lg
            : spacing.lg,
        }}
      />
    </View>
  );
}

function HeroEmpty({ onFind }: { onFind: () => void }) {
  return (
    <View style={styles.emptyCard}>
      <DisplayText size={26} color={palette.ink} style={styles.emptyHeadline}>
        What&rsquo;s for dinner?
      </DisplayText>
      <View style={{ height: spacing.xs }} />
      <BodyText size={15} color={palette.textSecondary} weight="medium">
        Tell us your energy, we&rsquo;ll deal a hand of five dinners.
      </BodyText>
      <View style={{ height: spacing.md }} />
      <PolishedButton
        label="Find tonight's dinner"
        tone="forest"
        onPress={onFind}
        trailingIcon={<ArrowRight size={14} color={palette.surface} />}
      />
    </View>
  );
}

function HeroPopulated({
  pick,
  onOpen,
  layout,
}: {
  pick: Recipe;
  onOpen: () => void;
  layout: TonightLayout;
}) {
  const art = useRecipeArt(pick);
  const completion = useSyncExternalStore(
    recipeCompletion.subscribe,
    () => recipeCompletion.get(pick.id),
    () => IDLE_COMPLETION,
  );
  const readiness = getRecipeReadiness(pick, completion);
  const protein = pick.nutritionalEstimate?.proteinG;
  const words = pick.title.trim().split(/\s+/);
  const lastWord = words[words.length - 1];
  const leadWords = words.slice(0, -1).join(' ');
  const heroKicker =
    readiness === 'fresh-idea'
      ? 'NEEDS A NEW IDEA'
      : readiness === 'retry'
        ? 'NEEDS RETRY'
        : readiness === 'unfinished'
          ? 'RECIPE UNFINISHED'
          : readiness === 'finishing'
            ? 'FINISHING RECIPE'
            : "TONIGHT\u2019S TABLE";
  const ctaLabel =
    readiness === 'fresh-idea'
      ? 'Open to replace'
      : readiness === 'retry'
        ? 'Open to retry'
        : readiness === 'unfinished'
          ? 'Finish recipe'
          : readiness === 'finishing'
            ? 'Open recipe'
            : 'Cook tonight';
  const asideCopy =
    readiness === 'fresh-idea'
      ? 'This idea couldn\u2019t be finished \u2014 open it to pick a fresh dinner.'
      : readiness === 'retry'
        ? 'Couldn\u2019t finish writing this recipe yet \u2014 tap to retry.'
        : readiness === 'unfinished'
          ? 'Open this dish to finish writing its ingredients and steps.'
          : readiness === 'finishing'
            ? 'Writing your full ingredients and steps now \u2014 tap to check in.'
            : null;
  const isErrorState = readiness === 'retry' || readiness === 'fresh-idea';
  const ctaTone = isErrorState ? 'rust' : 'forest';
  const ctaIconColor = palette.surface;
  return (
    <View>
      {/* The dish itself is tappable — title or plate opens the recipe. */}
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Open ${pick.title}`}
        style={({ pressed }) => [
          styles.heroArtRow,
          layout.split ? styles.heroArtRowSplit : null,
          pressed ? { opacity: 0.88 } : null,
        ]}
      >
        <View style={[styles.heroTitleCol, layout.split ? styles.heroTitleColSplit : null]}>
          <Mono
            size={10}
            bold
            color={isErrorState ? palette.destructive : palette.accentDeep}
          >
            {heroKicker}
          </Mono>
          <View style={{ height: 6 }} />
          <View style={styles.titleWrap}>
            {leadWords ? (
              <DisplayText size={33} color={palette.primary} style={styles.heroTitle}>
                {leadWords}
              </DisplayText>
            ) : null}
            <DisplayText
              size={33}
              color={palette.accent}
              style={[styles.heroTitle, styles.heroTitleItalic]}
            >
              {lastWord}
            </DisplayText>
            <BrushstrokeUnderline
              width={layout.heroUnderline}
              color={palette.accent}
              strokeWidth={3.4}
              style={styles.heroUnderline}
            />
          </View>
          {pick.hook && !layout.fullWidthHook ? (
            <ItalicText
              size={15}
              color={palette.textSecondary}
              numberOfLines={2}
              style={styles.heroHook}
            >
              {pick.hook}
            </ItalicText>
          ) : null}
        </View>
        {/* Keyed on the pick's id so a swap remounts the art with a fade-in
            instead of a hard cut. */}
        <Animated.View
          key={pick.id}
          entering={FadeIn.duration(250)}
          style={{ marginRight: -layout.heroBleed }}
        >
          <Vignette
            size={layout.heroPlate}
            localKey={art?.localImageKey as SeedMealKey | undefined}
            remoteUrl={art?.heroImageUrl}
            blurhash={art?.blurhash}
            imageStatus={art?.imageStatus}
            title={pick.title}
          />
          {protein != null ? (
            <ProteinChip proteinG={protein} size="sm" style={styles.heroProtein} />
          ) : null}
        </Animated.View>
      </Pressable>

      {pick.hook && layout.fullWidthHook ? (
        <ItalicText
          size={15}
          color={palette.textSecondary}
          numberOfLines={3}
          style={styles.heroHookFull}
        >
          {pick.hook}
        </ItalicText>
      ) : null}

      <View style={{ height: spacing.md }} />
      <MenuRow label="Estimated time" value={`${pick.timeMinutes} min`} />
      <MenuRow label="Serves" value={String(pick.servings)} />
      <MenuRow label="Cuisine" value={pick.cuisine} />
      {protein != null ? (
        <BodyText
          size={11}
          color={palette.textTertiary}
          style={styles.proteinDisclaimer}
        >
          Protein is an estimate per serving.
        </BodyText>
      ) : null}

      <View style={{ height: spacing.md }} />
      <PolishedButton
        label={ctaLabel}
        tone={ctaTone}
        onPress={onOpen}
        trailingIcon={<ArrowRight size={14} color={ctaIconColor} />}
      />
      {asideCopy ? (
        <>
          <View style={{ height: spacing.sm }} />
          <ItalicText size={14} style={styles.heroAside}>
            {asideCopy}
          </ItalicText>
        </>
      ) : null}
    </View>
  );
}

function MorePicks({
  picks,
  onSpotlight,
  onOpenRecipe,
  columns,
  flush,
}: {
  picks: { recipe: Recipe; idx: number }[];
  onSpotlight: (idx: number) => void;
  onOpenRecipe: (id: string) => void;
  columns: 1 | 2;
  flush: boolean;
}) {
  return (
    <View>
      {flush ? null : <View style={{ height: spacing.xl }} />}
      <View style={styles.sectionDivider}>
        <View style={styles.sectionRule} />
        <Mono size={10} bold color={palette.accentDeep}>
          SWAP TONIGHT&rsquo;S PICK
        </Mono>
        <View style={styles.sectionRule} />
      </View>
      <View style={{ height: spacing.sm }} />
      <ItalicText size={14} style={styles.heroAside}>
        Not feeling it? Tap a dish to trade.
      </ItalicText>
      <View style={{ height: spacing.sm }} />
      <View style={columns === 2 ? styles.pickGrid : null}>
        {picks.map(({ recipe, idx }) => (
          <View key={recipe.id} style={columns === 2 ? styles.pickGridCell : null}>
            <MorePickRow
              recipe={recipe}
              onSpotlight={() => onSpotlight(idx)}
              onPeek={() => onOpenRecipe(recipe.id)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

function MorePickRow({
  recipe,
  onSpotlight,
  onPeek,
}: {
  recipe: Recipe;
  onSpotlight: () => void;
  onPeek: () => void;
}) {
  const art = useRecipeArt(recipe);

  // Warm this alternate's art as soon as its row is visible — spotlight-first
  // otherwise only fires on detail-open, leaving a visible blank vignette.
  // Guarded client-side (hasRequestedRecipeArt) so re-renders don't spam; the
  // server also holds an atomic pending|failed→generating lock.
  useEffect(() => {
    if (recipe.id && isRecipeArtMissing(art) && !hasRequestedRecipeArt(recipe.id)) {
      void api.requestRecipeImage(recipe.id);
    }
  }, [recipe.id, art]);

  return (
    <Pressable
      onPress={onSpotlight}
      style={styles.menuRowPress}
      accessibilityRole="button"
      accessibilityLabel={`Swap ${recipe.title} in tonight`}
    >
      {/* Nested Pressable wins the tap over the row's — lets you peek at the
          recipe without committing to the swap. */}
      <Pressable
        onPress={onPeek}
        accessibilityRole="button"
        accessibilityLabel={`View ${recipe.title} recipe`}
      >
        <Vignette
          size={80}
          localKey={art?.localImageKey as SeedMealKey | undefined}
          remoteUrl={art?.heroImageUrl}
          blurhash={art?.blurhash}
          imageStatus={art?.imageStatus}
          title={recipe.title}
        />
      </Pressable>
      <View style={styles.menuRowCopy}>
        <BodyText
          size={15}
          weight="semi"
          color={palette.ink}
          numberOfLines={2}
        >
          {recipe.title}
        </BodyText>
        <Mono size={10} color={palette.textSecondary} numberOfLines={1}>
          {recipe.timeMinutes} min · {recipe.cuisine}
        </Mono>
      </View>
    </Pressable>
  );
}

function UpcomingStrip({
  days,
  plan,
  onOpenRecipe,
  onOpenWeek,
  columns,
  flush,
}: {
  days: ISODate[];
  plan: Record<ISODate, DayPlan>;
  onOpenRecipe: (id: string) => void;
  onOpenWeek: () => void;
  columns: 0 | 1 | 3;
  flush: boolean;
}) {
  const anyPlanned = days.some(
    (d) => plan[d]?.energy || (plan[d]?.recipes?.length ?? 0) > 0,
  );
  if (!anyPlanned) return null;

  if (columns === 1) {
    // Duo open-landscape right page: vertical editorial list matching the rest
    // of the spread — no clipped horizontal cards or giant empty boxes.
    return (
      <View>
        {flush ? null : <View style={{ height: spacing.xl }} />}
        <View style={styles.upcomingHeader}>
          <Mono size={10} bold color={palette.accentDeep}>
            UPCOMING
          </Mono>
          <Pressable
            onPress={onOpenWeek}
            hitSlop={8}
            style={styles.upcomingWeekLink}
            accessibilityRole="button"
            accessibilityLabel="Open full week"
          >
            <Mono size={10} color={palette.textSecondary}>
              OPEN WEEK
            </Mono>
            <ChevronRight size={12} color={palette.textSecondary} strokeWidth={2} />
          </Pressable>
        </View>
        <View style={{ height: spacing.sm }} />
        <View style={styles.upcomingList}>
          {days.map((date, idx) => (
            <UpcomingListRow
              key={date}
              date={date}
              day={plan[date]}
              isLast={idx === days.length - 1}
              onOpenRecipe={onOpenRecipe}
              onOpenWeek={onOpenWeek}
            />
          ))}
        </View>
      </View>
    );
  }

  const cards = days.map((date) => (
    <UpcomingCard
      key={date}
      date={date}
      day={plan[date]}
      onOpenRecipe={onOpenRecipe}
      onOpenWeek={onOpenWeek}
      fill={columns === 3}
    />
  ));

  return (
    <View>
      {flush ? null : <View style={{ height: spacing.xl }} />}
      <Mono size={10} bold color={palette.accentDeep}>
        UPCOMING
      </Mono>
      <View style={{ height: spacing.sm }} />
      {columns === 3 ? (
        // Wide single column (Duo open portrait): three equal cards, no scroller.
        <View style={styles.upcomingGrid}>{cards}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10 }}
        >
          {cards}
        </ScrollView>
      )}
    </View>
  );
}

function UpcomingListRow({
  date,
  day,
  isLast,
  onOpenRecipe,
  onOpenWeek,
}: {
  date: ISODate;
  day: DayPlan | undefined;
  isLast: boolean;
  onOpenRecipe: (id: string) => void;
  onOpenWeek: () => void;
}) {
  const pick = activePickFor(day);
  const art = useRecipeArt(pick ?? undefined);

  useEffect(() => {
    if (pick?.id && isRecipeArtMissing(art) && !hasRequestedRecipeArt(pick.id)) {
      void api.requestRecipeImage(pick.id);
    }
  }, [pick?.id, art]);

  const { weekday, month, day: d } = formatDayShort(date);
  const accessibilityLabel = pick
    ? `${weekday}: ${pick.title}`
    : day?.energy
      ? `${weekday}: tagged, not drafted yet`
      : `${weekday}: no plans`;

  if (!pick) {
    return (
      <Pressable
        onPress={onOpenWeek}
        style={({ pressed }) => [
          styles.upcomingRowOpen,
          isLast ? styles.recentRowLast : null,
          pressed ? { opacity: 0.72 } : null,
        ]}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <Mono size={9} bold color={day?.energy ? palette.accentDeep : palette.textSecondary}>
          {weekday} · {month} {d}
        </Mono>
        <View style={styles.upcomingOpenRight}>
          <BodyText
            size={13}
            weight="medium"
            color={day?.energy ? palette.textSecondary : palette.textTertiary}
            numberOfLines={1}
          >
            {day?.energy ? 'Tagged · draft in Week' : 'Open'}
          </BodyText>
          <ChevronRight size={14} color={palette.textTertiary} strokeWidth={2} />
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => onOpenRecipe(pick.id)}
      style={({ pressed }) => [
        styles.upcomingRowPlanned,
        isLast ? styles.recentRowLast : null,
        pressed ? { opacity: 0.8 } : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Vignette
        size={56}
        localKey={art?.localImageKey as SeedMealKey | undefined}
        remoteUrl={art?.heroImageUrl}
        blurhash={art?.blurhash}
        imageStatus={art?.imageStatus}
        title={pick.title}
      />
      <View style={styles.upcomingRowCopy}>
        <Mono size={9} bold color={palette.accentDeep}>
          {weekday} · {month} {d}
        </Mono>
        <View style={{ height: 2 }} />
        <BodyText
          size={15}
          weight="semi"
          color={palette.ink}
          numberOfLines={2}
        >
          {pick.title}
        </BodyText>
        <BodyText size={12} color={palette.textSecondary} numberOfLines={1}>
          {pick.timeMinutes} min · Serves {pick.servings}
        </BodyText>
      </View>
      <ChevronRight size={16} color={palette.textTertiary} strokeWidth={2} />
    </Pressable>
  );
}

function UpcomingCard({
  date,
  day,
  onOpenRecipe,
  onOpenWeek,
  fill,
}: {
  date: ISODate;
  day: DayPlan | undefined;
  onOpenRecipe: (id: string) => void;
  onOpenWeek: () => void;
  fill: boolean;
}) {
  const pick = activePickFor(day);
  const art = useRecipeArt(pick ?? undefined);

  // Same warm-on-visibility as MorePickRow (§5) — guarded so re-renders
  // don't spam; server holds an atomic pending|failed→generating lock.
  useEffect(() => {
    if (pick?.id && isRecipeArtMissing(art) && !hasRequestedRecipeArt(pick.id)) {
      void api.requestRecipeImage(pick.id);
    }
  }, [pick?.id, art]);

  const { weekday, month, day: d } = formatDayShort(date);
  const accessibilityLabel = pick
    ? `${weekday}: ${pick.title}`
    : day?.energy
      ? `${weekday}: tagged, not drafted yet`
      : `${weekday}: no plans`;
  return (
    <Pressable
      onPress={() => (pick ? onOpenRecipe(pick.id) : onOpenWeek())}
      style={[styles.upcomingCard, fill ? styles.upcomingCardFill : null]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Mono size={9} bold color={palette.accentDeep}>
        {weekday} · {month} {d}
      </Mono>
      <View style={{ height: spacing.xs }} />
      {pick ? (
        <>
          <Vignette
            size={64}
            localKey={art?.localImageKey as SeedMealKey | undefined}
            remoteUrl={art?.heroImageUrl}
            blurhash={art?.blurhash}
            imageStatus={art?.imageStatus}
            title={pick.title}
            style={styles.upcomingVignette}
          />
          <View style={{ height: spacing.xs }} />
          <BodyText
            size={12}
            weight="semi"
            color={palette.ink}
            numberOfLines={2}
          >
            {pick.title}
          </BodyText>
        </>
      ) : day?.energy ? (
        <BodyText
          size={12}
          weight="medium"
          color={palette.textSecondary}
          numberOfLines={2}
        >
          tagged · not drafted yet
        </BodyText>
      ) : (
        <BodyText
          size={12}
          weight="medium"
          color={palette.textTertiary}
          numberOfLines={2}
        >
          no plans
        </BodyText>
      )}
    </Pressable>
  );
}

function RecentCooks({
  days,
  plan,
  onOpenRecipe,
  flush = false,
}: {
  days: ISODate[];
  plan: Record<ISODate, DayPlan>;
  onOpenRecipe: (id: string) => void;
  flush?: boolean;
}) {
  if (days.length === 0) return null;

  return (
    <View>
      {flush ? null : <View style={{ height: spacing.xl }} />}
      <Mono size={10} bold color={palette.accentDeep}>
        YOU&rsquo;VE COOKED
      </Mono>
      <View style={{ height: spacing.sm }} />
      <View style={styles.recentList}>
        {days.map((date, idx) => {
          const pick = activePickFor(plan[date]);
          if (!pick) return null;
          return (
            <RecentRow
              key={date}
              date={date}
              pick={pick}
              isLast={idx === days.length - 1}
              onOpenRecipe={onOpenRecipe}
            />
          );
        })}
      </View>
    </View>
  );
}

function RecentRow({
  date,
  pick,
  isLast,
  onOpenRecipe,
}: {
  date: ISODate;
  pick: Recipe;
  isLast: boolean;
  onOpenRecipe: (id: string) => void;
}) {
  const art = useRecipeArt(pick);
  const { weekday, month, day: d } = formatDayShort(date);
  return (
    <Pressable
      onPress={() => onOpenRecipe(pick.id)}
      style={[styles.recentRow, isLast ? styles.recentRowLast : null]}
      accessibilityRole="button"
      accessibilityLabel={`${weekday}: ${pick.title}`}
    >
      <Vignette
        size={53}
        localKey={art?.localImageKey as SeedMealKey | undefined}
        remoteUrl={art?.heroImageUrl}
        blurhash={art?.blurhash}
        imageStatus={art?.imageStatus}
        title={pick.title}
      />
      <View style={{ flex: 1 }}>
        <Mono size={9} color={palette.textSecondary}>
          {weekday} · {month} {d}
        </Mono>
        <View style={{ height: 2 }} />
        <BodyText
          size={14}
          weight="semi"
          color={palette.ink}
          numberOfLines={2}
        >
          {pick.title}
        </BodyText>
      </View>
      <ChevronRight size={16} color={palette.textTertiary} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerBlock: {
    marginBottom: spacing.sm,
  },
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
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  kickerDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.textSecondary,
  },
  titleWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
  },
  brandTitle: {
    letterSpacing: -1.6,
    lineHeight: 48,
  },
  brandUnderline: {
    position: 'absolute',
    left: -4,
    bottom: -10,
  },
  emptyCard: {
    borderRadius: 22,
    padding: spacing.lg,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
  emptyHeadline: {
    letterSpacing: -0.4,
    lineHeight: 30,
  },
  heroTitle: {
    letterSpacing: -0.5,
  },
  heroTitleItalic: {
    fontFamily: fontFamily.displayItalic,
  },
  heroUnderline: {
    position: 'absolute',
    left: -4,
    bottom: -8,
  },
  heroHook: {
    marginTop: 14,
    lineHeight: 20,
  },
  heroHookFull: {
    marginTop: 12,
    lineHeight: 20,
  },
  heroArtRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  heroArtRowSplit: {
    alignItems: 'flex-start',
  },
  heroProtein: {
    position: 'absolute',
    left: -6,
    bottom: -6,
    transform: [{ rotate: '-6deg' }],
  },
  heroTitleCol: {
    flex: 1,
    justifyContent: 'center',
  },
  heroTitleColSplit: {
    justifyContent: 'flex-start',
  },
  heroAside: {
    textAlign: 'left',
  },
  proteinDisclaimer: {
    marginTop: 6,
  },
  sectionDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.statRuleColor,
  },
  menuRowPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 6,
  },
  menuRowCopy: {
    flex: 1,
    gap: 3,
  },
  upcomingCard: {
    width: 132,
    padding: spacing.sm + 2,
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
  upcomingCardFill: {
    width: undefined,
    flex: 1,
  },
  upcomingGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  pickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  pickGridCell: {
    width: '48%',
  },
  spread: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  // The fold band: a hairline centered in the gap between the two pages.
  spine: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  spineRule: {
    width: StyleSheet.hairlineWidth,
    flex: 1,
    backgroundColor: palette.statRuleColor,
  },
  upcomingVignette: {
    alignSelf: 'center',
  },
  upcomingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  upcomingWeekLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  upcomingList: {
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
    paddingHorizontal: spacing.md,
  },
  upcomingRowPlanned: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    paddingVertical: spacing.sm + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(42, 58, 38, 0.08)',
  },
  upcomingRowOpen: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(42, 58, 38, 0.08)',
  },
  upcomingRowCopy: {
    flex: 1,
    gap: 2,
  },
  upcomingOpenRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  recentList: {
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
    paddingHorizontal: spacing.md,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(42, 58, 38, 0.08)',
  },
  recentRowLast: {
    borderBottomWidth: 0,
  },
});
