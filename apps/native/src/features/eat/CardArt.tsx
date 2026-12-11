import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Recipe } from '@qook/shared';

import { FoodHeroImage } from '../../components/FoodHeroImage';
import { Vignette } from '../../components/Vignette';
import { DisplayText, Mono } from '../../components/Text';
import { palette, radius } from '../../design';
import { useRecipeArt } from '../../hooks/useRecipeArt';
import type { SeedMealKey } from '../../lib/assets';

// The ONE knob that decides how meal art is masked on the deck card. Flipped in
// the simulator during the A/B, not from mockups (spec: "final call made in the
// sim"). Same underlying square watercolor asset either way — zero image cost.
export const CARD_ART_MASK: 'circle' | 'square' = 'square';

const CIRCLE_DIAMETER = 240;
const SQUARE_HEIGHT = 300;

export function CardArt({
  recipe,
  height = SQUARE_HEIGHT,
  corners = 'top',
}: {
  recipe: Recipe;
  /** Art height — the deck sizes it per pose (short, closed, unfolded…). */
  height?: number;
  /** Which card corners the art sits in: top (vertical card) or left (split card). */
  corners?: 'top' | 'left';
}) {
  // Poll so the letter monogram upgrades to painted art in place as it lands.
  const art = useRecipeArt(recipe, { poll: true });
  // Track failure scoped to the current URL (resetting during render when the
  // URL changes so an A → B → A round trip gets a fresh load attempt).
  const heroImageUrl = art?.heroImageUrl;
  const [failedState, setFailedState] = useState<{ url?: string; failed: boolean }>({
    url: heroImageUrl,
    failed: false,
  });
  if (failedState.url !== heroImageUrl) {
    setFailedState({ url: heroImageUrl, failed: false });
  }
  const remoteUrl =
    failedState.url === heroImageUrl && failedState.failed ? undefined : heroImageUrl;
  const status = art?.imageStatus ?? recipe.imageStatus;
  const localKey = art?.localImageKey as SeedMealKey | undefined;
  const hasArt = !!remoteUrl || !!localKey;
  const painting = !hasArt && (status === 'pending' || status === 'generating');
  const letter = (recipe.title?.trim().charAt(0) || '·').toUpperCase();

  if (CARD_ART_MASK === 'circle') {
    return (
      <View style={styles.circleWrap}>
        <Vignette
          size={Math.min(CIRCLE_DIAMETER, Math.max(0, height - 24))}
          localKey={localKey}
          remoteUrl={remoteUrl}
          blurhash={art?.blurhash}
          imageStatus={status}
          title={recipe.title}
        />
        {painting ? <PaintingTick /> : null}
      </View>
    );
  }

  const shape = [
    styles.square,
    { height },
    corners === 'left' ? styles.squareLeft : styles.squareTop,
  ];

  return (
    <View style={[styles.squareWrap, corners === 'left' ? styles.squareWrapFill : null]}>
      {hasArt ? (
        <FoodHeroImage
          localKey={localKey}
          remoteUrl={remoteUrl}
          blurhash={art?.blurhash}
          height={height}
          // Split card: only the outer (left) corners round — the shape style
          // carries them; the inner edge meets the details column square.
          cornerRadius={corners === 'left' ? 0 : radius.sheet}
          style={shape}
          onError={() => setFailedState({ url: heroImageUrl, failed: true })}
        />
      ) : (
        <View
          style={[shape, styles.monogram]}
          accessibilityLabel={`${recipe.title}, no image yet`}
        >
          <DisplayText size={Math.round(Math.min(96, height * 0.32))} color={palette.accentDeep}>
            {letter}
          </DisplayText>
        </View>
      )}
      {painting ? <PaintingTick /> : null}
    </View>
  );
}

// Quiet "painting…" tick — designed, not apologetic (Treatment 04).
function PaintingTick() {
  return (
    <View style={styles.tick} pointerEvents="none">
      <Mono size={9} bold color={palette.accentDeep}>
        painting…
      </Mono>
    </View>
  );
}

const styles = StyleSheet.create({
  circleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  squareWrap: {
    width: '100%',
  },
  squareWrapFill: {
    height: '100%',
  },
  square: {
    width: '100%',
  },
  squareTop: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  squareLeft: {
    borderTopLeftRadius: radius.sheet,
    borderBottomLeftRadius: radius.sheet,
  },
  monogram: {
    backgroundColor: palette.well,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    position: 'absolute',
    bottom: 10,
    right: 12,
    backgroundColor: palette.surfaceTranslucent,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
});
