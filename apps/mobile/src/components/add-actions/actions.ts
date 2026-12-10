import type { Href } from 'expo-router';

import type { SFSymbolName } from '../icon';

export interface AddAction {
  id: 'add-expense' | 'scan-receipt' | 'settle-up';
  title: string;
  iosIcon: SFSymbolName;
  href: Href;
}

/** The "+" menu on the tab screens. */
export const ADD_ACTIONS: readonly AddAction[] = [
  { id: 'add-expense', title: 'Add expense', iosIcon: 'plus.circle', href: '/add-expense' },
  {
    id: 'scan-receipt',
    title: 'Scan receipt',
    iosIcon: 'doc.text.viewfinder',
    href: { pathname: '/add-expense', params: { source: 'scan' } },
  },
  { id: 'settle-up', title: 'Settle up', iosIcon: 'arrow.left.arrow.right', href: '/settle-up' },
];
