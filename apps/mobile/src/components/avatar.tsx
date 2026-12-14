import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Text } from './text';

const PALETTE = ['#6366f1', '#0e7490', '#15803d', '#b45309', '#be123c', '#7e22ce', '#0369a1', '#4d7c0f'];

export interface AvatarProps {
  name: string;
  imageUrl?: string | null;
  size?: number;
  /** Avatars next to a visible name are decorative; set this only when the avatar stands alone. */
  accessibilityLabel?: string;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function colorFor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length]!;
}

export function Avatar({ name, imageUrl, size = 40, accessibilityLabel }: AvatarProps) {
  const a11y = accessibilityLabel
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel }
    : { accessible: false, importantForAccessibility: 'no-hide-descendants' as const };
  return (
    <View
      {...a11y}
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(name) }]}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : (
        <Text
          allowFontScaling={false}
          style={{ color: '#ffffff', fontSize: size * 0.4, lineHeight: size * 0.5, fontWeight: '600' }}
        >
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
