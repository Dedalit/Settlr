import type { Href } from 'expo-router';

import type { SFSymbolName } from '../icon';

export interface AddAction {
  id: 'add-expense' | 'scan-receipt' | 'settle-up' | 'create-group' | 'add-friend';
  title: string;
  iosIcon: SFSymbolName;
  href: Href;
  /** Can't be started offline (the others explain it on their own screen). */
  needsConnection?: boolean;
}

/** The "+" menu on the tab screens. */
export const ADD_ACTIONS: readonly AddAction[] = [
  { id: 'add-expense', title: 'Add expense', iosIcon: 'plus.circle', href: '/add-expense' },
  {
    id: 'scan-receipt',
    title: 'Scan receipt',
    iosIcon: 'doc.text.viewfinder',
    href: { pathname: '/add-expense', params: { source: 'scan' } },
    needsConnection: true,
  },
  { id: 'settle-up', title: 'Settle up', iosIcon: 'arrow.left.arrow.right', href: '/settle-up' },
];

/** Extra items a tab can add to its "+" menu, shown after the common ones. */
export const CREATE_GROUP_ACTION: AddAction = {
  id: 'create-group',
  title: 'New group',
  iosIcon: 'person.3.sequence',
  href: '/create-group',
};

export const ADD_FRIEND_ACTION: AddAction = {
  id: 'add-friend',
  title: 'Add friend',
  iosIcon: 'person.badge.plus',
  href: '/add-friend',
};

export interface AddActionsProps {
  /** Tab-specific actions, e.g. "New group" on the Groups tab. */
  extraActions?: readonly AddAction[];
}
