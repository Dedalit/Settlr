import DocumentScanner from '@expo/material-symbols/document_scanner.xml';
import GroupAdd from '@expo/material-symbols/group_add.xml';
import PersonAdd from '@expo/material-symbols/person_add.xml';
import ReceiptLong from '@expo/material-symbols/receipt_long.xml';
import SyncAlt from '@expo/material-symbols/sync_alt.xml';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useIsOnline } from '@/features/query/query-client';
import { useTheme } from '@/theme';

import { Menu } from '../menu';
import { ADD_ACTIONS, type AddAction, type AddActionsProps } from './actions';

const ANDROID_ICONS: Record<AddAction['id'], number> = {
  'add-expense': ReceiptLong,
  'scan-receipt': DocumentScanner,
  'settle-up': SyncAlt,
  'create-group': GroupAdd,
  'add-friend': PersonAdd,
};

/**
 * Android: a floating "+" button at the bottom right
 * that opens a Material menu. Render it after the screen's content so it sits on top.
 */
export function AddActions({ extraActions = [] }: AddActionsProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const online = useIsOnline();
  const actions = [...ADD_ACTIONS, ...extraActions];
  return (
    <View style={styles.anchor} pointerEvents="box-none">
      <Menu
        items={actions.map((action) => {
          const unavailable = !online && action.needsConnection;
          return {
            id: action.id,
            title: unavailable ? `${action.title} (offline)` : action.title,
            androidIcon: ANDROID_ICONS[action.id],
            disabled: unavailable,
          };
        })}
        onSelect={(id) => {
          const action = actions.find((item) => item.id === id);
          if (action) router.push(action.href);
        }}
      >
        <View
          style={[styles.fab, { backgroundColor: colors.buttonFill }]}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Add"
          accessibilityHint="Add an expense, scan a receipt or settle up"
        >
          {/* A drawn plus: crisp at any size and no icon font needed. */}
          <View style={[styles.bar, { backgroundColor: colors.onButtonFill }]} />
          <View style={[styles.bar, styles.vertical, { backgroundColor: colors.onButtonFill }]} />
        </View>
      </Menu>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', right: 16, bottom: 16 },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  bar: { position: 'absolute', width: 20, height: 2.5, borderRadius: 2 },
  vertical: { transform: [{ rotate: '90deg' }] },
});
