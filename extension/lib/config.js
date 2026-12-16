/**
 * Extension configuration.
 *
 * APP_URL points at the local development app. Change it to your deployed
 * Powersignals origin before packaging a release build. ENGINE_URL is the
 * optional local quantitative engine; the extension falls back to its bundled
 * demonstration snapshot when the engine is not running.
 */
export const APP_URL = "http://127.0.0.1:5173";
export const APP_BOARD_PATH = "/signals/forex#signal-board";
export const ENGINE_URL = "http://127.0.0.1:8000";
export const ENGINE_STREAM_URL =
  "ws://127.0.0.1:8000/api/v1/ws?channels=signals,engine";
export const AUTO_LOCK_MINUTES = 30;
