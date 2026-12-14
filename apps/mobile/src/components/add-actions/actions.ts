import type { Href } from 'expo-router';

import { canScanReceipts } from '@/features/receipts/support';

import type { SFSymbolName } from '../icon';

export interface AddAction {
  id: 'add-expense' | 'scan-receipt' | 'settle-up' | 'create-group' | 'add-friend';
  title: string;
  iosIcon: SFSymbolName;
  href: Href;
}

const SCAN_RECEIPT: AddAction = {
  id: 'scan-receipt',
  title: 'Scan receipt',
  iosIcon: 'doc.text.viewfinder',
  href: { pathname: '/add-expense', params: { source: 'scan' } },
};

/** The "+" menu on the tab screens. */
export const ADD_ACTIONS: readonly AddAction[] = [
  { id: 'add-expense', title: 'Add expense', iosIcon: 'plus.circle', href: '/add-expense' },
  ...(canScanReceipts ? [SCAN_RECEIPT] : []),
  { id: 'settle-up', title: 'Settle up', iosIcon: 'arrow.left.arrow.right', href: '/settle-up' },
];

/** Read by screen readers after "Add". */
export const ADD_HINT = canScanReceipts ? 'Add an expense, scan a receipt or settle up' : 'Add an expense or settle up';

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
