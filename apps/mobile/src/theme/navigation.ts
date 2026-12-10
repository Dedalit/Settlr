import type { Stack } from 'expo-router';
import { useMemo, type ComponentProps } from 'react';
import { Platform } from 'react-native';

import { useTheme } from './index';

export type StackScreenOptions = Extract<NonNullable<ComponentProps<typeof Stack>['screenOptions']>, object>;

/** Native stack header styling shared by every stack (large titles and Liquid Glass on iOS). */
export function useStackScreenOptions(): StackScreenOptions {
  const { hex } = useTheme();
  return useMemo(
    () => ({
      headerLargeTitle: Platform.OS === 'ios',
      headerTransparent: Platform.OS === 'ios',
      headerShadowVisible: false,
      headerLargeTitleShadowVisible: false,
      headerTintColor: hex.tint,
      headerBackButtonDisplayMode: 'minimal',
    }),
    [hex.tint],
  );
}
