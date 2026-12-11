import React from 'react';
import {
  Image as ExpoImage,
  type ImageSource,
  type ImageStyle,
} from 'expo-image';
import { StyleSheet, type StyleProp } from 'react-native';
import { seedMeals, type SeedMealKey, defaultMealBlurhash } from '../lib/assets';
import { radius } from '../design';

export interface FoodHeroImageProps {
  localKey?: SeedMealKey;
  remoteUrl?: string;
  blurhash?: string;
  width?: number;
  height?: number;
  cornerRadius?: number;
  style?: StyleProp<ImageStyle>;
  // Fires when the image fails to load (e.g. a remote watercolor on flaky cell
  // service), so the caller can swap in its own monogram fallback.
  onError?: () => void;
}

export function FoodHeroImage({
  localKey,
  remoteUrl,
  blurhash = defaultMealBlurhash,
  width,
  height,
  cornerRadius = radius.card,
  style,
  onError,
}: FoodHeroImageProps) {
  const source: ImageSource | undefined = remoteUrl
    ? { uri: remoteUrl }
    : localKey
      ? (seedMeals[localKey] as ImageSource)
      : undefined;

  return (
    <ExpoImage
      source={source}
      placeholder={blurhash}
      placeholderContentFit="cover"
      contentFit="cover"
      transition={200}
      cachePolicy="memory-disk"
      onError={onError}
      style={[
        styles.base,
        { width, height, borderRadius: cornerRadius },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden' },
});
