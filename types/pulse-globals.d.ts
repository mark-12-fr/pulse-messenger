/**
 * Globals injected by the Next.js shell (app/page.tsx) before the client
 * bundle loads. Keep in sync with src/client/globals.d.ts.
 */
interface PulseConfig {
  backendUrl?: string;
}

interface Window {
  /** Set by the Next.js shell; legacy.html may also set it. */
  __MAINTENANCE__?: boolean;
  /** Backend base URL handed to the client bundle. */
  PULSE_CONFIG?: PulseConfig;
}
