import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import { useRouter, type Href } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Recipe } from '@qook/shared';

import { ScreenShell } from '../../components/ScreenShell';
import { PaperCard } from '../../components/PaperCard';
import { Vignette } from '../../components/Vignette';
import { DisplayText, Mono, ItalicText, BodyText } from '../../components/Text';
import { PolishedButton } from '../../components/PolishedButton';
import { IconPill } from '../../components/painted';
import { X, Info } from 'lucide-react-native';
import { palette, radius, spacing } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import {
  DECK_INLINE_ACTION_FLEX,
  deckCardLayout,
  type DeckCardLayout,
} from '../../design/screenLayouts';
import { useGenerationSession } from '../../stores/generationSession';
import { useWeekPlan, activePickFor } from '../../stores/weekPlan';
import { focusedRecipe, isExhausted, swipeSummary, sessionExcludeTitles } from './deckState';
import { localAccount } from '../../services/localAccount';
import { retryOnce, shouldPrefetchNextHand } from './handPrefetch';
import { buildRedealContext } from './redealContext';
import { unfilledResetNights } from './weekReset';
import { benchNoticeCopy } from './allocation';
import { todayISO } from '../week/weekDates';
import { artIndicesToRequest, urlsToPrefetch } from './imagePrefetch';
import { CardArt } from './CardArt';
import { useSwipeGesture } from '../swipe-night/useSwipeGesture';
import { api } from '../../services/api';
import { hasRequestedRecipeArt } from '../../hooks/recipeArtState';
import { recipeCompletion } from '../../services/completeRecipe';
import type { SeedMealKey } from '../../lib/assets';

const DOT_LEADER = '·'.repeat(80);
const FLIP_DURATION = 350;
const MAX_BACK_INGREDIENTS = 12;
const MAX_BACK_PLAN_LINES = 5;

// Card-back content: proposal teaser (ingredientNames/stepOutline written at
// deal time) takes priority; falls back to deriving from a full recipe's real
// ingredients/steps (cache-hit path); falls back to microcopy-only when
// neither exists yet.
function deriveCardBack(recipe: Recipe): {
  ingredients: string[];
  plan: string[];
  microcopy: string;
} {
  if (recipe.proposalIngredients?.length || recipe.proposalSteps?.length) {
    // Same caps as the full-recipe path — the back face is bounded by the
    // front's height, which shrinks on short / closed-Duo layouts.
    return {
      ingredients: (recipe.proposalIngredients ?? []).slice(0, MAX_BACK_INGREDIENTS),
      plan: (recipe.proposalSteps ?? [])
        .map((line) => truncateLine(line))
        .filter(Boolean)
        .slice(0, MAX_BACK_PLAN_LINES),
      microcopy: 'FULL RECIPE IS WRITTEN WHEN YOU PICK IT',
    };
  }
  const isFull = recipe.contentStatus !== 'proposal' || recipe.ingredients.length > 0;
  if (isFull) {
    const ingredients = recipe.ingredients
      .flatMap((g) => g.items.map((it) => it.parsed?.name ?? it.item))
      .filter(Boolean)
      .slice(0, MAX_BACK_INGREDIENTS);
    const plan = recipe.steps
      .flatMap((section) => section.steps.map((s) => truncateLine(s.instruction)))
      .filter(Boolean)
      .slice(0, MAX_BACK_PLAN_LINES);
    if (ingredients.length || plan.length) {
      return { ingredients, plan, microcopy: 'FULL RECIPE READY' };
    }
  }
  return { ingredients: [], plan: [], microcopy: 'FULL RECIPE IS WRITTEN WHEN YOU PICK IT' };
}

function truncateLine(text: string, maxLen = 40): string {
  const trimmed = text.trim();
  return trimmed.length <= maxLen ? trimmed : `${trimmed.slice(0, maxLen).trimEnd()}…`;
}

// Task 10 creates app/(eat)/allocate.tsx; typed routes can't see it yet from
// here, so this cast keeps the (identical at runtime) navigation working
// ahead of that route file landing.
const ALLOCATE_ROUTE = '/(eat)/allocate' as Href;

export function DeckScreen() {
  const router = useRouter();
  const { press } = useHaptics();
  const deck = useGenerationSession((s) => s.deck);
  const tier = useGenerationSession((s) => s.tier);
  const context = useGenerationSession((s) => s.context);
  const deckKeep = useGenerationSession((s) => s.deckKeep);
  const deckPass = useGenerationSession((s) => s.deckPass);
  const dealHand = useGenerationSession((s) => s.dealHand);
  const addToBench = useGenerationSession((s) => s.addToBench);
  const setBenchNotice = useGenerationSession((s) => s.setBenchNotice);
  const reset = useGenerationSession((s) => s.reset);
  const mode = useGenerationSession((s) => s.mode);
  const resetNights = useGenerationSession((s) => s.resetNights);
  const stageNextHand = useGenerationSession((s) => s.stageNextHand);
  const promoteNextHand = useGenerationSession((s) => s.promoteNextHand);
  const plan = useWeekPlan((s) => s.plan);
  const savedRecipeIds = useWeekPlan((s) => s.savedRecipeIds);
  const toggleSavedRecipe = useWeekPlan((s) => s.toggleSavedRecipe);
  const appendRecipeAndSelect = useWeekPlan((s) => s.appendRecipeAndSelect);
  const [dealing, setDealing] = useState(false);
  // Classify the deck's OWN surface: the modal sheet can be a ~440 pt
  // half-pane (Duo partially open) or a ~652 pt page sheet (open landscape)
  // inside a 951 pt window. The measured box is the ScrollView inside the
  // shell's top/left/right SafeAreaView, so only the bottom inset still
  // applies to it. Until it lays out, fall back to window + insets.
  const safeInsets = useSafeAreaInsets();
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const measured = surface.width > 0 && surface.height > 0;
  const cardLayout = deckCardLayout(
    useLayoutMetrics({
      gutter: 20,
      containerWidth: surface.width,
      containerHeight: surface.height,
      insets: measured ? { top: 0, left: 0, right: 0, bottom: safeInsets.bottom } : undefined,
    }),
  );

  // Set when Cook this tonight clears tonight's session on the way out, so the
  // no-deck bounce below can't override that navigation.
  const leavingRef = useRef(false);

  // Guard: no deck means the user landed here without a hand — bounce to energy.
  useEffect(() => {
    if (!deck && !leavingRef.current) router.replace('/(eat)/energy');
  }, [deck, router]);

  // Cleared explicitly when a fresh hand is dealt (handleFreshHand) — a
  // card-0-id key can collide across hands when cache-hits repeat a recipe,
  // which would silently skip the new hand's art requests.
  const requestedRef = useRef<number[]>([]);

  // Tracks the background hand-prefetch: whether one is currently in flight
  // and whether it ultimately failed (drives the "Deal again" card on
  // exhaustion). Failure is sticky until a manual re-deal — each auto-attempt
  // costs a quota unit, so the trigger effect must never re-arm on its own.
  const prefetchInFlightRef = useRef(false);
  const [prefetchFailed, setPrefetchFailed] = useState(false);

  // Prefetch art: first 3 at deal, then stay 2 ahead of the swiper.
  useEffect(() => {
    if (!deck) return;
    const indices = artIndicesToRequest(
      deck.position,
      deck.proposals.length,
      requestedRef.current
    );
    for (const i of indices) {
      const rec = deck.proposals[i];
      if (
        rec &&
        rec.imageStatus !== 'ready' &&
        !rec.heroImageUrl &&
        !hasRequestedRecipeArt(rec.id)
      ) {
        void api.requestRecipeImage(rec.id);
      }
      requestedRef.current.push(i);
    }
  }, [deck, deck?.position]);

  // Cleared alongside requestedRef on a fresh hand deal (handleFreshHand).
  const prefetchedUrlsRef = useRef<Set<string>>(new Set());

  // Prefetch hero image BYTES for upcoming cards as soon as their URL exists,
  // so the file is already in expo-image's disk/memory cache before the card
  // mounts (art generation is requested 2 ahead above; this stays in sync with
  // whichever URLs have actually landed).
  useEffect(() => {
    if (!deck) return;
    const urls = urlsToPrefetch(deck.position, deck.proposals, prefetchedUrlsRef.current);
    for (const url of urls) {
      prefetchedUrlsRef.current.add(url);
      ExpoImage.prefetch(url, { cachePolicy: 'memory-disk' })
        .then((ok) => {
          if (!ok) prefetchedUrlsRef.current.delete(url);
        })
        .catch(() => {
          prefetchedUrlsRef.current.delete(url);
        });
    }
  }, [deck, deck?.position]);

  // Count nights this reset still needs to fill (excludes days already carrying
  // a committed recipe). Drives whether another hand is worth prefetching.
  const unfilledNights = React.useMemo(() => {
    if (mode !== 'week') return 0;
    const filled = new Set(
      Object.keys(plan).filter((date) => activePickFor(plan[date as keyof typeof plan]) != null),
    );
    return unfilledResetNights(resetNights, filled).length;
  }, [mode, resetNights, plan]);

  const prefetchNextHand = useCallback(() => {
    if (!tier || !deck) return;
    prefetchInFlightRef.current = true;
    const sum = swipeSummary(deck);
    const excludeTitles = sessionExcludeTitles(deck);
    const redealContext = buildRedealContext({ voiceContext: context, summary: sum, excludeTitles });
    void (async () => {
      try {
        // One silent retry, awaited inside this invocation so the in-flight
        // ref stays true until BOTH attempts settle (a recursive call would
        // let the finally below clear the ref while the retry is still
        // pending, opening a duplicate-call window mid-flight).
        const signal = localAccount.signal;
        const hand = await retryOnce(() => api.generateProposals(tier, redealContext, undefined, signal));
        if (!signal.aborted) stageNextHand(hand);
      } catch {
        setPrefetchFailed(true);
      } finally {
        prefetchInFlightRef.current = false;
      }
    })();
  }, [tier, deck, context, stageNextHand]);

  useEffect(() => {
    // prefetchFailed gates re-arming: once both attempts are spent, any deck
    // mutation (a swipe, a reconcile) would otherwise re-satisfy the pure
    // trigger and fire another billable call. Only handleFreshHand un-sticks.
    if (!deck || mode !== 'week' || prefetchFailed) return;
    const fire = shouldPrefetchNextHand({
      position: deck.position,
      handSize: deck.proposals.length,
      unfilledNights,
      prefetchInFlight: prefetchInFlightRef.current,
      nextHandReady: deck.nextHand != null,
    });
    if (fire) {
      prefetchNextHand();
    }
  }, [deck, mode, unfilledNights, prefetchNextHand, prefetchFailed]);

  // When the current hand runs out and a prefetched hand is staged, reveal it.
  useEffect(() => {
    if (deck && isExhausted(deck) && deck.nextHand != null) {
      requestedRef.current = [];
      promoteNextHand();
    }
  }, [deck, promoteNextHand]);

  // Fire phase-2 for a kept/cooked card; adopt the final (possibly redirected)
  // full row so allocation writes real ingredients. Fire-and-forget.
  const runFill = useCallback((recipe: Recipe) => {
    if (recipe.contentStatus === 'full') return;
    void recipeCompletion.complete(recipe).catch(() => {
      // Shared completion state is shown with an explicit retry in detail.
    });
  }, []);

  const saveIfNew = useCallback(
    (id: string) => {
      if (!savedRecipeIds.includes(id)) toggleSavedRecipe(id);
    },
    [savedRecipeIds, toggleSavedRecipe]
  );

  const focused = deck ? focusedRecipe(deck) : null;

  const handleKeep = useCallback(() => {
    if (!focused) return;
    saveIfNew(focused.id);
    runFill(focused);
    deckKeep();
  }, [focused, saveIfNew, runFill, deckKeep]);

  const handlePass = useCallback(() => {
    deckPass();
  }, [deckPass]);

  // Cook this tonight skips allocation: the card becomes tonight's spotlight
  // and the user lands on it. appendRecipeAndSelect is non-destructive — a
  // dinner already planned for tonight stays as an alternate under "more
  // picks" (same as Cook tonight in recipe detail). Earlier keeps this session
  // stay saved; in week mode they also go to the bench for other nights.
  const handleCookTonight = useCallback(() => {
    if (!focused || !deck || leavingRef.current) return;
    leavingRef.current = true;
    press();
    saveIfNew(focused.id);
    // Write before the fill starts so its reconcile upgrades this plan entry.
    appendRecipeAndSelect(todayISO(), focused);
    runFill(focused);
    const otherKeeps = deck.kept.filter((r) => r.id !== focused.id);
    if (mode === 'week') {
      if (otherKeeps.length) {
        addToBench(otherKeeps);
        setBenchNotice(benchNoticeCopy(otherKeeps.length));
      }
    } else {
      reset();
    }
    router.replace({ pathname: '/(modals)/recipe/[id]', params: { id: focused.id } });
  }, [focused, deck, press, saveIfNew, appendRecipeAndSelect, runFill, mode, addToBench, setBenchNotice, reset, router]);

  const goAllocateOrHome = useCallback(() => {
    press();
    if (deck && deck.kept.length > 0) {
      router.replace(ALLOCATE_ROUTE);
    } else if (mode === 'week') {
      // Passed-on-everything is the mainline week exit: the passes ARE the
      // bench, so the session must survive this close (it clears on the next
      // weekly reset, spec D7).
      router.replace('/(tabs)/week');
    } else {
      reset();
      router.replace('/(tabs)/tonight');
    }
  }, [press, deck, mode, router, reset]);

  const handleClose = useCallback(() => {
    press();
    // Keeps stay saved (savedRecipeIds); if any were kept, let the user place
    // them, otherwise just leave.
    goAllocateOrHome();
  }, [press, goAllocateOrHome]);

  const handleFreshHand = useCallback(() => {
    if (!tier) return;
    press();
    setPrefetchFailed(false);
    setDealing(true);
    void (async () => {
      try {
        // Manual re-deals carry the same swipe steering + exclude set as the
        // background prefetch (spec §1.1.9) — a plain-context deal would
        // happily repeat the titles the user just swiped through.
        const live = useGenerationSession.getState().deck;
        const dealContext = live
          ? buildRedealContext({
              voiceContext: context,
              summary: swipeSummary(live),
              excludeTitles: sessionExcludeTitles(live),
            })
          : context || undefined;
        const recipes = await api.generateProposals(tier, dealContext || undefined);
        requestedRef.current = [];
        prefetchedUrlsRef.current = new Set();
        dealHand(recipes);
      } catch {
        /* keep the exhausted state; the button can be tapped again */
      } finally {
        setDealing(false);
      }
    })();
  }, [tier, press, context, dealHand]);

  if (!deck) return null;

  const keptCount = deck.kept.length;
  const exhausted = isExhausted(deck);
  const cardIndex =
    deck.position < deck.proposals.length ? deck.position + 1 : deck.proposals.length;
  const handKicker = focused
    ? `${cardIndex} of ${deck.proposals.length} · ${
        deck.encoreId === focused.id ? 'from your kitchen' : focused.cuisine.toLowerCase()
      }`
    : `${cardIndex} of ${deck.proposals.length}`;

  return (
    <ScreenShell
      horizontalPadding={20}
      scrollProps={{
        onLayout: (e) => {
          const { width, height } = e.nativeEvent.layout;
          setSurface((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        },
      }}
    >
      <View
        style={[
          styles.masthead,
          cardLayout.maxWidth != null
            ? { maxWidth: cardLayout.maxWidth, width: '100%', alignSelf: 'center' }
            : null,
        ]}
      >
        <Mono size={10} bold color={palette.accentDeep}>
          {handKicker}
        </Mono>
        <IconPill onPress={handleClose} accessibilityLabel="Close">
          <X size={16} color={palette.ink} strokeWidth={2.2} />
        </IconPill>
      </View>

      <View style={{ height: spacing.md }} />

      {/* Always-mounted stage: pose changes only restyle it, so the DeckCard
          below keeps its tree (and its flipped state) across rotate / fold. */}
      <View
        style={[
          styles.stage,
          cardLayout.maxWidth != null ? { maxWidth: cardLayout.maxWidth } : null,
        ]}
      >
        {dealing ? (
          <View style={styles.emptyWell}>
            <Mono size={10} bold color={palette.accentDeep}>
              reshuffling…
            </Mono>
            <View style={{ height: spacing.sm }} />
            <DisplayText size={24} color={palette.primary}>
              Dealing a fresh hand
            </DisplayText>
          </View>
        ) : exhausted ? (
          <View style={styles.emptyWell}>
            <Mono size={10} bold color={palette.accentDeep}>
              {prefetchFailed ? "couldn't deal the next hand" : "that's the hand"}
            </Mono>
            <View style={{ height: spacing.sm }} />
            <DisplayText size={26} color={palette.primary} style={{ textAlign: 'center' }}>
              {prefetchFailed
                ? 'Deal again?'
                : keptCount > 0
                  ? keptCount === 1
                    ? '1 dinner saved'
                    : `${keptCount} dinners saved`
                  : 'Nothing grabbed you?'}
            </DisplayText>
            <View style={{ height: spacing.md }} />
            {keptCount > 0 ? (
              <>
                <ItalicText size={14} style={{ textAlign: 'center' }}>
                  {keptCount === 1
                    ? 'Ready to put it on your plan, or deal another hand?'
                    : 'Ready to place them on your week, or deal another hand?'}
                </ItalicText>
                <View style={{ height: spacing.md }} />
                <PolishedButton label="Continue to planning" tone="forest" onPress={goAllocateOrHome} />
                <View style={{ height: spacing.sm }} />
                <PolishedButton label="Deal a fresh hand" tone="cream" onPress={handleFreshHand} />
              </>
            ) : (
              <PolishedButton label="Deal a fresh hand" tone="forest" onPress={handleFreshHand} />
            )}
          </View>
        ) : focused ? (
          <DeckCard
            key={`${focused.id}-${deck.position}`}
            recipe={focused}
            isEncore={focused.id === deck.encoreId}
            primaryCookTonight={mode === 'tonight'}
            onKeep={handleKeep}
            onPass={handlePass}
            onCookTonight={handleCookTonight}
            layout={cardLayout}
          />
        ) : null}

        <View style={styles.footer}>
          {keptCount > 0 ? (
            <Pressable onPress={goAllocateOrHome} accessibilityRole="button" style={styles.keptTray}>
              <View style={styles.keptStrip}>
                {deck.kept.slice(0, 5).map((r) => (
                  <Vignette
                    key={r.id}
                    size={34}
                    localKey={r.localImageKey as SeedMealKey | undefined}
                    remoteUrl={r.heroImageUrl}
                    imageStatus={r.imageStatus}
                    title={r.title}
                    style={styles.keptChip}
                  />
                ))}
              </View>
              <Mono size={11} bold color={palette.accentDeep}>
                {keptCount === 1 ? 'plan 1 saved →' : `plan ${keptCount} saved →`}
              </Mono>
            </Pressable>
          ) : (
            <View style={{ height: 34 }} />
          )}
        </View>
      </View>
    </ScreenShell>
  );
}

export function DeckCard({
  recipe,
  isEncore,
  primaryCookTonight = false,
  cookLabel = 'Cook this tonight →',
  keepLabel = 'Save for later',
  onKeep,
  onPass,
  onCookTonight,
  layout = DEFAULT_CARD_LAYOUT,
}: {
  recipe: Recipe;
  isEncore?: boolean;
  primaryCookTonight?: boolean;
  cookLabel?: string;
  keepLabel?: string;
  onKeep: () => void;
  onPass: () => void;
  // Omitted when there is no immediate cook/preview action.
  onCookTonight?: () => void;
  layout?: DeckCardLayout;
}) {
  const [cardWidth, setCardWidth] = useState(0);
  const { pan, cardStyle, likeOverlayStyle, passOverlayStyle } = useSwipeGesture({
    onLike: onKeep,
    onPass,
    cardWidth,
  });
  const horizontal = layout.orientation === 'horizontal';
  const { tap } = useHaptics();
  const proteinG = recipe.nutritionalEstimate?.proteinG;

  // 0 = showing the front face, 1 = showing the back. Resets on remount —
  // the caller keys DeckCard by `${recipe.id}-${position}`, so a fresh card
  // always starts unflipped.
  const flip = useSharedValue(0);
  const [flipped, setFlipped] = useState(false);
  const toggleFlip = useCallback(() => {
    tap();
    const next = flip.get() === 0 ? 1 : 0;
    flip.set(withTiming(next, { duration: FLIP_DURATION }));
    setFlipped(next === 1);
  }, [tap, flip]);

  // NO backfaceVisibility anywhere: on-device Fabric mishandles it under
  // animated rotateY (both faces culled → blank card; sim doesn't reproduce
  // it, and moving it into the animated style didn't fix it either). Instead
  // each face hard-cuts opacity at the flip midpoint — the card is edge-on
  // and invisible there, so the cut is imperceptible, and exactly one face
  // is ever composited regardless of how the renderer treats culling.
  const frontFaceStyle = useAnimatedStyle(() => ({
    opacity: flip.value < 0.5 ? 1 : 0,
    transform: [
      { perspective: 1200 },
      { rotateY: `${interpolate(flip.value, [0, 1], [0, 180])}deg` },
    ],
  }));
  // Back rotates -180 → 0 (not 180 → 360): the visible half of the flip
  // stays inside the well-supported 3D range on device.
  const backFaceStyle = useAnimatedStyle(() => ({
    opacity: flip.value < 0.5 ? 0 : 1,
    transform: [
      { perspective: 1200 },
      { rotateY: `${interpolate(flip.value, [0, 1], [-180, 0])}deg` },
    ],
  }));

  const cardBack = deriveCardBack(recipe);

  return (
    <View
      style={styles.cardArea}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        setCardWidth((prev) => (prev === w ? prev : w));
      }}
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={cardStyle}>
          <View style={styles.flipStack}>
            <Animated.View
              style={[styles.flipFace, frontFaceStyle]}
              pointerEvents={flipped ? 'none' : 'auto'}
            >
              <PaperCard
                padding={0}
                cornerRadius={radius.sheet}
                style={horizontal ? [styles.cardSplit, { height: layout.cardHeight }] : null}
              >
                <View style={horizontal ? styles.splitArt : null}>
                  <CardArt
                    recipe={recipe}
                    height={layout.artHeight}
                    corners={horizontal ? 'left' : 'top'}
                  />
                </View>
                <View style={[styles.cardBody, horizontal ? styles.splitBody : null]}>
                  {isEncore ? (
                    <>
                      <Mono size={10} bold color={palette.accent}>
                        from your kitchen
                      </Mono>
                      <View style={{ height: 4 }} />
                    </>
                  ) : null}
                  <DisplayText
                    size={26}
                    color={palette.ink}
                    numberOfLines={layout.titleLines}
                    style={styles.cardTitle}
                  >
                    {recipe.title}
                  </DisplayText>
                  {/* numberOfLines={0} means unlimited in RN — 0 hides it. */}
                  {recipe.hook && layout.hookLines !== 0 ? (
                    <>
                      <View style={{ height: 4 }} />
                      <ItalicText
                        size={15}
                        color={palette.textSecondary}
                        numberOfLines={layout.hookLines}
                      >
                        {recipe.hook}
                      </ItalicText>
                    </>
                  ) : null}
                  <View style={{ height: spacing.sm }} />
                  <View style={styles.statRow}>
                    <Mono size={10} color={palette.textSecondary}>
                      {recipe.timeMinutes} min
                    </Mono>
                    <Text style={styles.leaderText} numberOfLines={1} ellipsizeMode="clip">
                      {DOT_LEADER}
                    </Text>
                    <Mono size={10} color={palette.textSecondary}>
                      {proteinG ? `${proteinG}g protein` : recipe.cuisine.toLowerCase()}
                    </Mono>
                  </View>
                </View>
              </PaperCard>
            </Animated.View>

            <Animated.View
              style={[styles.flipFace, styles.flipFaceBack, backFaceStyle]}
              pointerEvents={flipped ? 'auto' : 'none'}
            >
              <Pressable
                style={styles.backPressable}
                onPress={toggleFlip}
                accessibilityRole="button"
                accessibilityLabel="Flip back to the recipe card"
              >
                {/* Plain View, NOT PaperCard: PaperCard puts `style` on its
                    inner view while its outer shadow wrapper has no height,
                    breaking the flex:1 chain — on device (Fabric) the whole
                    back subtree collapsed to zero height and the flipped
                    card rendered blank. (Codex-diagnosed, 2026-07-13.) */}
                <View style={styles.backCard}>
                  {/* Scrolls inside the card bounds — a short art height
                      (closed Duo, phone landscape) can't clip the plan. */}
                  <ScrollView
                    style={styles.backScroll}
                    contentContainerStyle={styles.backBody}
                    showsVerticalScrollIndicator={false}
                  >
                    <Mono size={10} bold color={palette.accentDeep}>
                      {recipe.cuisine.toLowerCase()}
                    </Mono>
                    <View style={{ height: 4 }} />
                    <DisplayText size={20} color={palette.ink} numberOfLines={2}>
                      {recipe.title}
                    </DisplayText>
                    <View style={{ height: spacing.md }} />

                    {cardBack.ingredients.length ? (
                      <>
                        <Mono size={10} bold color={palette.accentDeep}>
                          ingredients
                        </Mono>
                        <View style={{ height: spacing.xs }} />
                        <BodyText size={15} color={palette.text}>
                          {cardBack.ingredients.join(', ')}
                        </BodyText>
                        <View style={{ height: spacing.md }} />
                      </>
                    ) : null}

                    {cardBack.plan.length ? (
                      <>
                        <Mono size={10} bold color={palette.accentDeep}>
                          the plan
                        </Mono>
                        <View style={{ height: spacing.xs }} />
                        {cardBack.plan.map((line, i) => (
                          <View key={i} style={styles.planRow}>
                            <Mono size={12} color={palette.textSecondary}>
                              {String(i + 1).padStart(2, '0')}
                            </Mono>
                            <BodyText size={15} color={palette.text} style={styles.planLineText}>
                              {line}
                            </BodyText>
                          </View>
                        ))}
                      </>
                    ) : null}

                    <View style={styles.backSpacer} />
                    <Mono size={10} color={palette.textTertiary} style={styles.backMicrocopy}>
                      {cardBack.microcopy}
                    </Mono>
                  </ScrollView>
                </View>
              </Pressable>
            </Animated.View>

            <IconPill
              onPress={toggleFlip}
              accessibilityLabel={flipped ? 'Show the recipe card' : 'Show ingredients and plan'}
              style={[
                styles.infoPill,
                horizontal && !flipped ? styles.infoPillLeft : styles.infoPillRight,
              ]}
            >
              <Info size={16} color={palette.ink} strokeWidth={2.2} />
            </IconPill>
          </View>

          {/* Drag-following card tint: green wash growing toward keep,
              rust wash toward toss. Same drivers as the stamps. */}
          <Animated.View
            pointerEvents="none"
            style={[styles.dragWash, { backgroundColor: palette.washAffirm }, likeOverlayStyle]}
          />
          <Animated.View
            pointerEvents="none"
            style={[styles.dragWash, { backgroundColor: palette.washRust }, passOverlayStyle]}
          />
          <Animated.View pointerEvents="none" style={[styles.overlay, styles.likeOverlay, likeOverlayStyle]}>
            <Mono bold size={14} color={palette.affirm}>
              keep
            </Mono>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.overlay, styles.passOverlay, passOverlayStyle]}>
            <Mono bold size={14} color={palette.accentDeep}>
              toss
            </Mono>
          </Animated.View>
        </Animated.View>
      </GestureDetector>

      <SwipeHints flat={layout.inlineActions} />

      {onCookTonight && layout.inlineActions ? (
        // A landscape spread has room for all three actions on one row; the
        // cook label gets the widest share so its arrow never wraps.
        <View style={styles.actionRow}>
          <View style={styles.inlineToss}>
            <PolishedButton label="Toss" tone="ghost" onPress={onPass} />
          </View>
          <View style={{ width: spacing.sm }} />
          <View style={styles.inlineKeep}>
            <PolishedButton
              label={keepLabel}
              tone={primaryCookTonight ? 'cream' : 'forest'}
              onPress={onKeep}
            />
          </View>
          <View style={{ width: spacing.sm }} />
          <View style={styles.inlineCook}>
            <PolishedButton
              label={cookLabel}
              tone={primaryCookTonight ? 'forest' : 'cream'}
              onPress={onCookTonight}
            />
          </View>
        </View>
      ) : onCookTonight && primaryCookTonight ? (
        <>
          <PolishedButton label={cookLabel} tone="forest" onPress={onCookTonight} />
          <View style={{ height: spacing.sm }} />
          <View style={styles.actionRow}>
            <View style={styles.actionHalf}>
              <PolishedButton label="Toss" tone="ghost" onPress={onPass} />
            </View>
            <View style={{ width: spacing.sm }} />
            <View style={styles.actionHalf}>
              <PolishedButton label={keepLabel} tone="cream" onPress={onKeep} />
            </View>
          </View>
        </>
      ) : (
        <>
          <View style={styles.actionRow}>
            <View style={styles.actionHalf}>
              <PolishedButton label="Toss" tone="ghost" onPress={onPass} />
            </View>
            <View style={{ width: spacing.sm }} />
            <View style={styles.actionHalf}>
              <PolishedButton label={keepLabel} tone="forest" onPress={onKeep} />
            </View>
          </View>
          {onCookTonight ? (
            <>
              <View style={{ height: spacing.sm }} />
              <PolishedButton label={cookLabel} tone="cream" onPress={onCookTonight} />
            </>
          ) : null}
        </>
      )}
    </View>
  );
}

const DEFAULT_CARD_LAYOUT: DeckCardLayout = {
  orientation: 'vertical',
  maxWidth: undefined,
  artHeight: 300,
  cardHeight: undefined,
  inlineActions: false,
  titleLines: 2,
  hookLines: undefined,
};

// Swipe-direction hints under the card: an arrow arcing down-left for toss,
// down-right for save, in the decision colors at whisper volume. Wide cards
// carry their actions inline, so the arrows run flat instead of pointing
// down into the Cook button.
function SwipeHints({ flat = false }: { flat?: boolean }) {
  return (
    <View style={styles.hintRow}>
      <View style={styles.hintSide}>
        <Svg width={44} height={20} viewBox="0 0 44 20">
          <Path
            d={flat ? 'M40 10 L6 10' : 'M40 3 Q22 18 6 10'}
            stroke={palette.accentDeep}
            strokeWidth={1.4}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d={flat ? 'M10 6 L6 10 L10 14' : 'M11 10.1 L6 10 L9.1 13.9'}
            stroke={palette.accentDeep}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </Svg>
        <Mono size={9} color={palette.accentDeep}>
          toss
        </Mono>
      </View>
      <View style={styles.hintSide}>
        <Mono size={9} color={palette.affirm}>
          swipe to save
        </Mono>
        <Svg width={44} height={20} viewBox="0 0 44 20">
          <Path
            d={flat ? 'M4 10 L38 10' : 'M4 3 Q22 18 38 10'}
            stroke={palette.affirm}
            strokeWidth={1.4}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d={flat ? 'M34 6 L38 10 L34 14' : 'M33 10.1 L38 10 L34.9 13.9'}
            stroke={palette.affirm}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  masthead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardArea: {
    width: '100%',
  },
  stage: {
    width: '100%',
    alignSelf: 'center',
  },
  cardBody: {
    padding: spacing.md,
  },
  cardSplit: {
    flexDirection: 'row',
    overflow: 'hidden',
  },
  splitArt: {
    width: '50%',
  },
  splitBody: {
    flex: 1,
    justifyContent: 'center',
  },
  cardTitle: {
    letterSpacing: -0.5,
    lineHeight: 30,
  },
  flipStack: {
    width: '100%',
  },
  flipFace: {
    width: '100%',
  },
  flipFaceBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backPressable: {
    flex: 1,
  },
  // Carries PaperCard's look (surface, radius, hairline ring) directly so
  // flex:1 reaches a bounded parent — see the render-site comment.
  backCard: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.haloRing,
    overflow: 'hidden',
  },
  backScroll: {
    flex: 1,
  },
  backBody: {
    flexGrow: 1,
    padding: spacing.md,
  },
  backSpacer: {
    flex: 1,
    minHeight: spacing.md,
  },
  backMicrocopy: {
    textAlign: 'center',
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.xs,
  },
  planLineText: {
    flex: 1,
    marginLeft: spacing.xs,
  },
  infoPill: {
    position: 'absolute',
    top: spacing.sm,
    zIndex: 5,
  },
  infoPillRight: {
    right: spacing.sm,
  },
  infoPillLeft: {
    left: spacing.sm,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  leaderText: {
    flex: 1,
    marginHorizontal: 8,
    fontSize: 12,
    letterSpacing: 3,
    color: palette.statRuleColor,
  },
  actionRow: {
    flexDirection: 'row',
  },
  actionHalf: {
    flex: 1,
  },
  inlineToss: {
    flex: DECK_INLINE_ACTION_FLEX.toss,
  },
  inlineKeep: {
    flex: DECK_INLINE_ACTION_FLEX.keep,
  },
  inlineCook: {
    flex: DECK_INLINE_ACTION_FLEX.cook,
  },
  overlay: {
    position: 'absolute',
    top: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 2,
    borderRadius: radius.tiny,
    backgroundColor: palette.surfaceTranslucent,
  },
  likeOverlay: {
    right: spacing.md,
    borderColor: palette.affirm,
    transform: [{ rotate: '-8deg' }],
  },
  passOverlay: {
    left: spacing.md,
    borderColor: palette.accentDeep,
    transform: [{ rotate: '8deg' }],
  },
  dragWash: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.sheet,
  },
  hintRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    opacity: 0.55,
  },
  hintSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emptyWell: {
    borderRadius: 18,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl + spacing.lg,
    backgroundColor: palette.well,
    alignItems: 'center',
  },
  footer: {
    marginTop: spacing.lg,
  },
  keptTray: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  keptStrip: {
    flexDirection: 'row',
  },
  keptChip: {
    marginRight: -8,
    borderWidth: 2,
    borderColor: palette.background,
  },
});
