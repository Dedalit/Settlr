import PersonRemove from '@expo/material-symbols/person_remove.xml';
import ReceiptLong from '@expo/material-symbols/receipt_long.xml';
import SyncAlt from '@expo/material-symbols/sync_alt.xml';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Menu } from '@/components/menu';
import { sizes, useTheme } from '@/theme';

import type { FriendMenuAction, FriendMenuProps } from './friend-menu-items';

const ICONS: Record<FriendMenuAction, number> = {
  'add-expense': ReceiptLong,
  'settle-up': SyncAlt,
  remove: PersonRemove,
};

/** Android: a "more" button at the end of the row opens a Material menu. */
export function FriendMenu({ name, items, onSelect, disabled, children, testID }: FriendMenuProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <View style={styles.content}>{children}</View>
      {disabled ? null : (
        <Menu
          items={items.map((item) => ({
            id: item.id,
            title: item.title,
            androidIcon: ICONS[item.id],
            destructive: item.destructive,
          }))}
          onSelect={(id) => onSelect(id as FriendMenuAction)}
        >
          <View
            style={styles.more}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${name}`}
            testID={testID}
          >
            <Icon ios="ellipsis" android="more_vert" size={24} color={colors.secondaryText} />
          </View>
        </Menu>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  content: { flex: 1 },
  more: { width: sizes.minTouch, height: sizes.minTouch, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
});
