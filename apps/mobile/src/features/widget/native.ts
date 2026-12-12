import type { WidgetEntry } from './model';

// There is only an iOS widget (native.ios.ts).

export function hasWidget(): boolean {
  return false;
}

export function writeWidget(_entries: WidgetEntry[]): void {}
