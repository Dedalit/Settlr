import type { Stack } from 'expo-router';
import { useMemo, type ComponentProps } from 'react';
import { Platform } from 'react-native';

import { useIsWide, useTheme } from './index';

export type StackScreenOptions = Extract<NonNullable<ComponentProps<typeof Stack>['screenOptions']>, object>;

/**
 * Native stack header styling shared by every stack (large titles and Liquid Glass on iOS).
 *
 * Wide windows use the standard centred title instead of a large title: content there is a
 * centred column, and a large title would sit at the window's left edge, away from it.
 */
export function useStackScreenOptions(): StackScreenOptions {
  const { hex } = useTheme();
  const wide = useIsWide();
  return useMemo(
    () => ({
      headerLargeTitle: Platform.OS === 'ios' && !wide,
      headerTransparent: Platform.OS === 'ios',
      headerShadowVisible: false,
      headerLargeTitleShadowVisible: false,
      headerTintColor: hex.tint,
      headerBackButtonDisplayMode: 'minimal',
    }),
    [hex.tint, wide],
  );
}
