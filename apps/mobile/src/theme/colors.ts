import { DynamicColorIOS, PlatformColor, type ColorValue } from 'react-native';

// Brand: indigo #6366f1 (the website's --primary). Purple is an accent only.
export const brand = {
  indigo: '#6366f1',
  /** Lighter indigo for text and icons on dark backgrounds (contrast). */
  indigoLight: '#818cf8',
} as const;

export interface ThemeColors {
  /** Plain screen background. */
  background: ColorValue;
  /** Background behind grouped sections (lists, forms). */
  groupedBackground: ColorValue;
  /** Section / card surface on top of groupedBackground. */
  card: ColorValue;
  text: ColorValue;
  secondaryText: ColorValue;
  tertiaryText: ColorValue;
  placeholder: ColorValue;
  separator: ColorValue;
  /** Fill of text fields and subtle controls. */
  fill: ColorValue;
  /** Accent for icons, links and selected states. */
  tint: ColorValue;
  /** Background of filled (primary) buttons. */
  buttonFill: ColorValue;
  /** Text and icons on buttonFill. */
  onButtonFill: ColorValue;
  /** Background of tinted (secondary) buttons. */
  tintedFill: ColorValue;
  danger: ColorValue;
  /** Positive money amounts ("owes you"). Always paired with words, never colour alone. */
  positive: ColorValue;
  /** Negative money amounts ("you owe"). Always paired with words, never colour alone. */
  negative: ColorValue;
  warningFill: ColorValue;
  onWarningFill: ColorValue;
}

/** Hex values used where a plain string colour is required (navigation theme, status bar). */
export interface ThemeHexColors {
  tint: string;
  background: string;
  card: string;
  text: string;
  border: string;
}

// iOS: system colours (they follow light/dark and Increase Contrast by themselves).
export const iosColors: ThemeColors = {
  background: PlatformColor('systemBackground'),
  groupedBackground: PlatformColor('systemGroupedBackground'),
  card: PlatformColor('secondarySystemGroupedBackground'),
  text: PlatformColor('label'),
  secondaryText: PlatformColor('secondaryLabel'),
  tertiaryText: PlatformColor('tertiaryLabel'),
  placeholder: PlatformColor('placeholderText'),
  separator: PlatformColor('separator'),
  fill: PlatformColor('tertiarySystemFill'),
  tint: DynamicColorIOS({ light: brand.indigo, dark: brand.indigoLight }),
  buttonFill: brand.indigo,
  onButtonFill: '#ffffff',
  tintedFill: DynamicColorIOS({ light: 'rgba(99,102,241,0.14)', dark: 'rgba(129,140,248,0.22)' }),
  danger: PlatformColor('systemRed'),
  positive: DynamicColorIOS({ light: '#15803d', dark: '#4ade80' }),
  negative: DynamicColorIOS({ light: '#c2410c', dark: '#fb923c' }),
  warningFill: DynamicColorIOS({ light: '#fef3c7', dark: '#422006' }),
  onWarningFill: DynamicColorIOS({ light: '#78350f', dark: '#fde68a' }),
};

export const iosHex: Record<'light' | 'dark', ThemeHexColors> = {
  light: { tint: brand.indigo, background: '#f2f2f7', card: '#ffffff', text: '#000000', border: '#c6c6c8' },
  dark: { tint: brand.indigoLight, background: '#000000', card: '#1c1c1e', text: '#ffffff', border: '#38383a' },
};

// Android: Material 3 scheme generated from the brand indigo (SchemeFidelity, seed #6366f1).
const m3 = {
  light: {
    primary: '#4648d4',
    onPrimary: '#ffffff',
    secondaryContainer: '#bdbefe',
    onSecondaryContainer: '#494b83',
    error: '#ba1a1a',
    surface: '#fcf8ff',
    onSurface: '#1b1b23',
    onSurfaceVariant: '#464554',
    surfaceContainerLow: '#f5f2fe',
    surfaceContainer: '#efecf8',
    surfaceContainerHighest: '#e4e1ed',
    outline: '#767586',
    outlineVariant: '#c7c4d7',
  },
  dark: {
    primary: '#c0c1ff',
    onPrimary: '#1000a9',
    secondaryContainer: '#42447b',
    onSecondaryContainer: '#b2b3f2',
    error: '#ffb4ab',
    surface: '#13131b',
    onSurface: '#e4e1ed',
    onSurfaceVariant: '#c7c4d7',
    surfaceContainerLow: '#1b1b23',
    surfaceContainer: '#1f1f27',
    surfaceContainerHighest: '#34343d',
    outline: '#908fa0',
    outlineVariant: '#464554',
  },
} as const;

function androidColors(scheme: 'light' | 'dark'): ThemeColors {
  const c = m3[scheme];
  const dark = scheme === 'dark';
  return {
    background: c.surface,
    groupedBackground: c.surface,
    card: c.surfaceContainer,
    text: c.onSurface,
    secondaryText: c.onSurfaceVariant,
    tertiaryText: c.outline,
    placeholder: c.outline,
    separator: c.outlineVariant,
    fill: c.surfaceContainerHighest,
    tint: c.primary,
    buttonFill: c.primary,
    onButtonFill: c.onPrimary,
    tintedFill: c.secondaryContainer,
    danger: c.error,
    positive: dark ? '#4ade80' : '#15803d',
    negative: dark ? '#fb923c' : '#c2410c',
    warningFill: dark ? '#422006' : '#fef3c7',
    onWarningFill: dark ? '#fde68a' : '#78350f',
  };
}

export const androidLight = androidColors('light');
export const androidDark = androidColors('dark');

export const androidHex: Record<'light' | 'dark', ThemeHexColors> = {
  light: {
    tint: m3.light.primary,
    background: m3.light.surface,
    card: m3.light.surfaceContainer,
    text: m3.light.onSurface,
    border: m3.light.outlineVariant,
  },
  dark: {
    tint: m3.dark.primary,
    background: m3.dark.surface,
    card: m3.dark.surfaceContainer,
    text: m3.dark.onSurface,
    border: m3.dark.outlineVariant,
  },
};
