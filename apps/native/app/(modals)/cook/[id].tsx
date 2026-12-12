import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CookScreen } from '../../../src/features/cook/CookScreen';

export default function CookModeRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CookScreen recipeId={id ?? ''} />;
}
