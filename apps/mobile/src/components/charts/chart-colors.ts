import { useMemo } from 'react';
import { Platform } from 'react-native';

import { brand, useTheme } from '@/theme';

// Charts are drawn with react-native-svg, which needs plain colour strings (no PlatformColor),
// so each platform and appearance gets its own hex palette. iOS: the brand indigo with Apple's
// system colours; Android: the Material 3 scheme from the same seed, with tonal companions.

export interface ChartColors {
  /** Main series (bars). */
  primary: string;
  /** Second series (e.g. "settled"). */
  secondary: string;
  /** Category slices, in order. */
  categorical: readonly string[];
  /** "Everything else" and other neutral slices. */
  neutral: string;
  /** Grid lines and the baseline. */
  grid: string;
  /** Axis label text. */
  axisText: string;
  /** Emphasised axis label (today). */
  emphasisText: string;
  /** The card behind the chart (donut hole, slice gaps). */
  surface: string;
}

const PALETTES: Record<'ios' | 'android', Record<'light' | 'dark', ChartColors>> = {
  ios: {
    light: {
      primary: brand.indigo,
      secondary: '#30b0c7',
      categorical: [brand.indigo, '#30b0c7', '#ff9500', '#ff2d55', '#34c759', '#af52de'],
      neutral: '#8e8e93',
      grid: '#e5e5ea',
      axisText: '#6c6c70',
      emphasisText: '#000000',
      surface: '#ffffff',
    },
    dark: {
      primary: brand.indigoLight,
      secondary: '#40c8e0',
      categorical: [brand.indigoLight, '#40c8e0', '#ff9f0a', '#ff375f', '#30d158', '#bf5af2'],
      neutral: '#8e8e93',
      grid: '#38383a',
      axisText: '#98989f',
      emphasisText: '#ffffff',
      surface: '#1c1c1e',
    },
  },
  android: {
    light: {
      primary: '#4648d4',
      secondary: '#00687a',
      categorical: ['#4648d4', '#00687a', '#8b5000', '#a0405e', '#386a20', '#7b4e98'],
      neutral: '#767586',
      grid: '#c7c4d7',
      axisText: '#464554',
      emphasisText: '#1b1b23',
      surface: '#efecf8',
    },
    dark: {
      primary: '#c0c1ff',
      secondary: '#5dd5f0',
      categorical: ['#c0c1ff', '#5dd5f0', '#ffb870', '#ffb1c5', '#9dd67f', '#e3b6ff'],
      neutral: '#908fa0',
      grid: '#464554',
      axisText: '#c7c4d7',
      emphasisText: '#e4e1ed',
      surface: '#1f1f27',
    },
  },
};

export function useChartColors(): ChartColors {
  const { dark } = useTheme();
  return useMemo(() => PALETTES[Platform.OS === 'ios' ? 'ios' : 'android'][dark ? 'dark' : 'light'], [dark]);
}

/** Bar corners: rounded like Swift Charts on iOS, the Material shape on Android. */
export const barRadius = Platform.OS === 'ios' ? 4 : 6;
