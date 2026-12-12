// When the app asks "Turn on notifications?". Plain rules, no device access.

/**
 * unknown: not read yet. askable: the system can still show its question. on: allowed. blocked:
 * only the system settings can change it.
 */
export type PermissionState = 'unknown' | 'askable' | 'on' | 'blocked';

/** The parts of expo-notifications' permission answer that matter here. */
export interface PermissionAnswer {
  granted: boolean;
  status: string;
  canAskAgain: boolean;
  ios?: { status?: number };
}

/** iOS UNAuthorizationStatus: delivered quietly, or allowed for a while (App Clips). */
const IOS_PARTLY_ALLOWED = new Set([3, 4]);

export function permissionState(answer: PermissionAnswer, platform: string): PermissionState {
  if (answer.status === 'granted') return 'on';
  // Android: allowed as a permission, but switched off for the app in the system settings.
  if (answer.granted) return 'blocked';
  if (platform === 'ios') {
    if (answer.ios?.status !== undefined && IOS_PARTLY_ALLOWED.has(answer.ios.status)) return 'on';
    return answer.status === 'undetermined' ? 'askable' : 'blocked';
  }
  // Android 13+ says "denied" before anyone was asked, so `canAskAgain` is what counts there.
  return answer.canAskAgain ? 'askable' : 'blocked';
}

export interface AskHistory {
  /** How often our own sheet was shown, and when last (ms). */
  count: number;
  lastAt: number | null;
  /** The system's own question was shown. */
  systemAsked: boolean;
}

export const NEVER_ASKED: AskHistory = { count: 0, lastAt: null, systemAsked: false };

export const MAX_ASKS = 2;
export const ASK_AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * After something worth being told about, at most twice and 30 days apart, and never once the
 * system's question has been answered. Opening the sheet from the account is always possible.
 */
export function shouldAsk(permission: PermissionState, history: AskHistory, now: number): boolean {
  if (permission !== 'askable' || history.systemAsked) return false;
  if (history.count >= MAX_ASKS) return false;
  // A clock that went back also counts as "not yet".
  return history.lastAt === null || now - history.lastAt >= ASK_AGAIN_AFTER_MS;
}

/** Reads a stored history; anything unreadable counts as never asked. */
export function parseAskHistory(text: string | null): AskHistory {
  try {
    const value: unknown = text ? JSON.parse(text) : null;
    if (typeof value !== 'object' || value === null) return NEVER_ASKED;
    const { count, lastAt, systemAsked } = value as Partial<AskHistory>;
    return {
      count: typeof count === 'number' && count > 0 ? Math.floor(count) : 0,
      lastAt: typeof lastAt === 'number' ? lastAt : null,
      systemAsked: systemAsked === true,
    };
  } catch {
    return NEVER_ASKED;
  }
}
