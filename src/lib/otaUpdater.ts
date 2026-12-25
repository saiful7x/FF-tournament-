import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

interface OtaManifest {
  version: string;
  url: string;
  sha256?: string;
  builtAt?: string;
  size?: number;
}

export interface OtaReadyDetail {
  version: string;
  bundleId: string;
}

export const OTA_READY_EVENT = 'fftour:ota-ready';

const LAST_CHECK_KEY = 'ffops_ota_last_check_ms';
const QUEUED_VERSION_KEY = 'ffops_ota_queued_version';
const CHECK_THROTTLE_MS = 60_000;

let initialized = false;
let checkInFlight = false;

function readEnv(key: 'VITE_OTA_MANIFEST_URL' | 'VITE_APP_BUNDLE_VERSION'): string {
  const env = import.meta.env as Record<string, string | undefined>;
  return (env[key] || '').trim();
}

export async function applyOtaBundleNow(bundleId: string): Promise<void> {
  if (!Capacitor.isNativePlatform() || !bundleId) return;
  try {
    await CapacitorUpdater.set({ id: bundleId });
  } catch {
    // Fallback: next() already queued it for the next app background/restart
  }
}

export async function checkForOtaUpdate(force = false): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (checkInFlight) return;

  const manifestUrl = readEnv('VITE_OTA_MANIFEST_URL');
  if (!manifestUrl || !manifestUrl.startsWith('https://')) return;

  if (!force) {
    try {
      const lastMs = Number(window.localStorage.getItem(LAST_CHECK_KEY) || 0);
      if (Date.now() - lastMs < CHECK_THROTTLE_MS) return;
    } catch {
      // Ignore storage errors
    }
  }

  checkInFlight = true;
  try {
    try {
      window.localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }

    const sep = manifestUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${manifestUrl}${sep}_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return;

    const manifest = (await res.json()) as Partial<OtaManifest>;
    const remoteVersion = String(manifest.version || '').trim();
    const remoteUrl = String(manifest.url || '').trim();
    const remoteChecksum = String(manifest.sha256 || '').trim().toLowerCase();

    if (!remoteVersion || !remoteUrl.startsWith('https://')) return;

    const builtinVersion = readEnv('VITE_APP_BUNDLE_VERSION');
    const current = await CapacitorUpdater.current();
    const activeVersion =
      current.bundle.id !== 'builtin' && current.bundle.version
        ? current.bundle.version.trim()
        : builtinVersion;

    if (activeVersion && activeVersion === remoteVersion) {
      try {
        window.localStorage.removeItem(QUEUED_VERSION_KEY);
      } catch {
        // Ignore storage errors
      }
      return;
    }

    try {
      const queued = window.localStorage.getItem(QUEUED_VERSION_KEY);
      if (queued === remoteVersion) return;
    } catch {
      // Ignore storage errors
    }

    const downloadOptions: { url: string; version: string; checksum?: string } = {
      url: remoteUrl,
      version: remoteVersion,
    };
    if (/^[a-f0-9]{64}$/.test(remoteChecksum)) {
      downloadOptions.checksum = remoteChecksum;
    }

    const bundle = await CapacitorUpdater.download(downloadOptions);
    await CapacitorUpdater.next({ id: bundle.id });

    try {
      window.localStorage.setItem(QUEUED_VERSION_KEY, remoteVersion);
    } catch {
      // Ignore storage errors
    }

    window.dispatchEvent(
      new CustomEvent<OtaReadyDetail>(OTA_READY_EVENT, {
        detail: { version: remoteVersion, bundleId: bundle.id },
      })
    );
  } catch {
    // Stay silently on the current working bundle if offline or Pages isn't enabled yet
  } finally {
    checkInFlight = false;
  }
}

export function initOtaUpdater(): void {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;

  // Confirm to the native plugin that this bundle loaded cleanly (prevents auto-rollback)
  void CapacitorUpdater.notifyAppReady().catch(() => {});

  // Check shortly after launch so initial splash screen and auth stay fast
  window.setTimeout(() => {
    void checkForOtaUpdate(true);
  }, 1800);

  // Re-check whenever the user returns to the app from background
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForOtaUpdate(false);
    }
  });
}
