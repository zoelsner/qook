import { Stack } from 'expo-router';
import { palette } from '../../src/design';

export default function ModalLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        presentation: 'modal',
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      {/* Cooking Mode takes the whole window — on an open Duo that is the
          full two-page countertop spread around the fold, not a page sheet. */}
      <Stack.Screen
        name="cook/[id]"
        options={{ presentation: 'fullScreenModal' }}
      />
    </Stack>
  );
}
