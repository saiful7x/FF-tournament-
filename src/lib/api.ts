import { Capacitor } from '@capacitor/core';

const DEFAULT_NATIVE_API_BASE =
  'https://ais-pre-3vw2wnfmtsfa7viv54lgel-19070205497.asia-southeast1.run.app';

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (typeof window === 'undefined') return cleanPath;
  const envBase = (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envBase) return `${envBase}${cleanPath}`;
  if (
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  ) {
    return `${DEFAULT_NATIVE_API_BASE}${cleanPath}`;
  }
  return cleanPath;
}
