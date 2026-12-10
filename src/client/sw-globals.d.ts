/**
 * Ambient types for the service worker (src/client/sw.ts).
 * No imports/exports: tsconfig.sw.json compiles this as a classic worker.
 */

interface NotificationOptions {
  /** Non-standard Chromium/Android vibration pattern. */
  vibrate?: number[];
  /** Chromium re-alert flag. */
  renotify?: boolean;
}
