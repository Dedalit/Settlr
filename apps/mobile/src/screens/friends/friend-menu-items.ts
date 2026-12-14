import type { SFSymbolName } from '@/components/icon';

export type FriendMenuAction = 'add-expense' | 'settle-up' | 'remove';

export interface FriendMenuItem {
  id: FriendMenuAction;
  title: string;
  iosIcon: SFSymbolName;
  destructive?: boolean;
}

/** The actions offered for a friend in the list (context menu on iOS, "more" menu on Android). */
export function friendMenuItems({ settledUp }: { settledUp: boolean }): FriendMenuItem[] {
  return [
    { id: 'add-expense', title: 'Add expense', iosIcon: 'plus.circle' },
    ...(settledUp ? [] : [{ id: 'settle-up' as const, title: 'Settle up', iosIcon: 'arrow.left.arrow.right' as const }]),
    { id: 'remove', title: 'Remove friend', iosIcon: 'person.badge.minus', destructive: true },
  ];
}

export interface FriendMenuProps {
  /** Who the menu is for, read by screen readers ("More actions for Anna"). */
  name: string;
  items: readonly FriendMenuItem[];
  onSelect: (id: FriendMenuAction) => void;
  disabled?: boolean;
  /** The row. */
  children: React.ReactNode;
  testID?: string;
}
