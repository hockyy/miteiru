// Imported first in pages/_app.tsx: window.backend must exist before any page effect calls it.
// A no-op during static export / SSR and outside the Tauri app.
import {installTauriBridge} from './tauriBridge';

// The detached display receives text only. A second backend would own its own
// capture process, language packs and database connections.
if (typeof window !== 'undefined' && !/^\/captions\/?$/.test(window.location.pathname)) {
  installTauriBridge();
}
