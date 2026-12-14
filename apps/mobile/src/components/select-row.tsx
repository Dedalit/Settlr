import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { sizes, spacing, useTheme } from '@/theme';

import { Icon } from './icon';
import { Menu, type MenuItem } from './menu';
import { Text } from './text';

export interface SelectOption {
  id: string;
  title: string;
  iosIcon?: MenuItem['iosIcon'];
  androidIcon?: MenuItem['androidIcon'];
}

export interface SelectRowProps {
  label: string;
  options: readonly SelectOption[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Shown when nothing is selected. */
  placeholder?: string;
  disabled?: boolean;
  testID?: string;
}

/**
 * A form row that shows the current choice and opens a native menu of options (SwiftUI menu
 * on iOS, Material dropdown on Android). For short lists: Android menus don't scroll.
 */
export function SelectRow({ label, options, selectedId, onSelect, placeholder = 'None', disabled, testID }: SelectRowProps) {
  const { colors } = useTheme();
  // The native menu sizes its trigger to the content; the row gets the full width explicitly so
  // the whole row opens the menu.
  const [width, setWidth] = useState<number | null>(null);
  const selected = options.find((option) => option.id === selectedId);
  const valueText = selected?.title ?? placeholder;

  const row = (
    <View
      style={[styles.row, width !== null ? { width } : null, disabled ? styles.disabled : null]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${valueText}`}
      accessibilityHint="Opens a list to choose from"
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
    >
      <Text style={styles.label}>{label}</Text>
      <View style={styles.value}>
        <Text tone={selected ? 'tint' : 'secondary'} style={styles.valueText} numberOfLines={2}>
          {valueText}
        </Text>
        <Icon
          ios="chevron.up.chevron.down"
          android="arrow_drop_down"
          size={Platform.OS === 'ios' ? 13 : 20}
          color={colors.secondaryText}
        />
      </View>
    </View>
  );

  if (disabled) return row;
  return (
    <View onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}>
      <Menu
        title={label}
        style={styles.menu}
        items={options.map((option) => ({
          id: option.id,
          title: option.title,
          iosIcon: option.iosIcon,
          androidIcon: option.androidIcon,
          selected: option.id === selectedId,
        }))}
        onSelect={onSelect}
      >
        {row}
      </Menu>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { alignSelf: 'stretch' },
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.md,
    rowGap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  label: { flexShrink: 0 },
  value: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, flexShrink: 1, marginLeft: 'auto' },
  valueText: { flexShrink: 1, textAlign: 'right' },
  disabled: { opacity: 0.4 },
});
