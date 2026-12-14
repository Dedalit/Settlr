// Oldest app version the API still supports, per platform. Older apps get 426 "update_required"
// from every /api/* route except /api/app/config, which serves these values (see src/middleware.ts).
export const MINIMUM_APP_VERSION = {
  ios: "1.0.0",
  android: "1.0.0",
} as const;
