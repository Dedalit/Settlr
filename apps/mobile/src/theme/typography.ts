import { Platform, type TextStyle } from 'react-native';

// Text styles follow the platform scales (iOS text styles, Material 3 type scale). Font sizes
// scale with the user's text size setting (Dynamic Type / font scale); layouts must wrap.

export type TextVariant =
  | 'largeTitle'
  | 'title'
  | 'title2'
  | 'headline'
  | 'body'
  | 'callout'
  | 'subheadline'
  | 'footnote'
  | 'caption'
  | 'amountLarge';

const ios: Record<TextVariant, TextStyle> = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700' },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  callout: { fontSize: 16, lineHeight: 21 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
  amountLarge: { fontSize: 40, lineHeight: 48, fontWeight: '700', fontVariant: ['tabular-nums'] },
};

const android: Record<TextVariant, TextStyle> = {
  largeTitle: { fontSize: 32, lineHeight: 40, fontWeight: '400' },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '400' },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '400' },
  headline: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  body: { fontSize: 16, lineHeight: 24 },
  callout: { fontSize: 16, lineHeight: 22 },
  subheadline: { fontSize: 14, lineHeight: 20 },
  footnote: { fontSize: 12, lineHeight: 16 },
  caption: { fontSize: 11, lineHeight: 16, fontWeight: '500' },
  amountLarge: { fontSize: 40, lineHeight: 48, fontWeight: '500', fontVariant: ['tabular-nums'] },
};

export const typography = Platform.OS === 'ios' ? ios : android;
