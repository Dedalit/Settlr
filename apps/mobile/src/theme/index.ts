import { DarkTheme, DefaultTheme, type Theme as NavigationTheme } from 'expo-router';
import { useMemo } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { androidDark, androidHex, androidLight, iosColors, iosHex, type ThemeColors, type ThemeHexColors } from './colors';

export { brand, type ThemeColors } from './colors';
export { typography, type TextVariant } from './typography';

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radii = Platform.select({
  ios: { field: 12, card: 26, button: 999, avatar: 999 },
  default: { field: 4, card: 16, button: 999, avatar: 999 },
});

/** Row and touch-target heights (44pt iOS / 48dp Android minimum). */
export const sizes = Platform.select({
  ios: { minTouch: 44, row: 44, button: 50, field: 44 },
  default: { minTouch: 48, row: 56, button: 48, field: 56 },
});

/** Content never gets wider than this on iPad / large windows; it is centred instead. */
export const maxContentWidth = 720;

export interface Theme {
  dark: boolean;
  colors: ThemeColors;
  hex: ThemeHexColors;
}

/** The app follows the system light/dark setting; there is no in-app theme setting. */
export function useTheme(): Theme {
  const dark = useColorScheme() === 'dark';
  return useMemo(() => {
    const scheme = dark ? 'dark' : 'light';
    if (Platform.OS === 'ios') return { dark, colors: iosColors, hex: iosHex[scheme] };
    return { dark, colors: dark ? androidDark : androidLight, hex: androidHex[scheme] };
  }, [dark]);
}

export function useNavigationTheme(): NavigationTheme {
  const { dark, hex } = useTheme();
  return useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: hex.tint,
        background: hex.background,
        card: hex.card,
        text: hex.text,
        border: hex.border,
      },
    };
  }, [dark, hex]);
}
