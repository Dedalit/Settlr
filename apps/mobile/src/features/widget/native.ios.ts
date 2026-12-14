import { requireOptionalNativeModule } from 'expo';

import type balanceWidget from '@/widgets/balance-widget';

import type { WidgetEntry } from './model';

/** False in an app built without the widget extension. */
export function hasWidget(): boolean {
  return requireOptionalNativeModule('ExpoWidgets') !== null;
}

/** Replaces everything the widget shows, now and later. Does nothing without the extension. */
export function writeWidget(entries: WidgetEntry[]): void {
  if (!hasWidget()) return;
  // Loaded here and not with an import: without the native module, loading it would throw.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded = require('@/widgets/balance-widget') as { default: typeof balanceWidget };
  loaded.default.updateTimeline(entries);
}
