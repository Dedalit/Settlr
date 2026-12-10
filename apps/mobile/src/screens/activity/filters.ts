import type { SFSymbolName } from '@/components/icon';
import type { ActivityFilter } from '@/features/activity/model';

/** Icons in the filter menu (iOS; Android's dropdown shows the titles only). */
export const FILTER_ICONS: Record<ActivityFilter, { iosIcon: SFSymbolName }> = {
  all: { iosIcon: 'list.bullet' },
  expenses: { iosIcon: 'receipt' },
  settlements: { iosIcon: 'arrow.left.arrow.right' },
  friends: { iosIcon: 'person.crop.circle.badge.plus' },
  members: { iosIcon: 'person.2' },
};
