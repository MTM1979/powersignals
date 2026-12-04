/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SIGNAL_FEED_URL?: string;
  readonly VITE_SIGNAL_FEED_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
