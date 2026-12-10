import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Menu } from '@/components/menu';

import type { FriendMenuAction, FriendMenuProps } from './friend-menu-items';

/**
 * iOS: the row opens a native context menu on a long press; a tap still opens the friend. Screen
 * reader users get the same actions as accessibility actions on the row.
 */
export function FriendMenu({ items, onSelect, disabled, children, testID }: FriendMenuProps) {
  // The context menu sizes its trigger to the content: give the row the full width explicitly.
  const [width, setWidth] = useState<number | null>(null);
  if (disabled) return <>{children}</>;
  return (
    <View onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))} testID={testID}>
      <Menu
        openOnLongPress
        style={styles.menu}
        items={items.map((item) => ({
          id: item.id,
          title: item.title,
          iosIcon: item.iosIcon,
          destructive: item.destructive,
        }))}
        onSelect={(id) => onSelect(id as FriendMenuAction)}
      >
        <View style={width !== null ? { width } : styles.fill}>{children}</View>
      </Menu>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { alignSelf: 'stretch' },
  fill: { alignSelf: 'stretch' },
});
