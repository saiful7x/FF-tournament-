import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';

type BackEntry = {
  id: number;
  priority: number;
  handler: () => void;
};

type RootBackHandler = () => boolean;

declare global {
  interface Window {
    __ffTourHandleBack?: () => 'handled' | 'exit';
  }
}

let nextEntryId = 1;
let historySeq = 1;
let webListenerInitialized = false;
let suppressNextPop = 0;
const stack: BackEntry[] = [];
let onRootBackCallback: RootBackHandler | null = null;

function isNativePlatform(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function pickTopEntry(): BackEntry | null {
  if (stack.length === 0) return null;
  let best = stack[0];
  for (let i = 1; i < stack.length; i += 1) {
    const candidate = stack[i];
    if (
      candidate.priority > best.priority ||
      (candidate.priority === best.priority && candidate.id > best.id)
    ) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Core single-step back dispatcher shared by both native Android OnBackPressedCallback
 * and browser/PWA popstate events.
 * Returns 'exit' ONLY when at root screen and onRootBackCallback confirms double-back exit.
 */
export function executeBackAction(): 'handled' | 'exit' {
  const top = pickTopEntry();
  if (top) {
    top.handler();
    return 'handled';
  }

  if (onRootBackCallback) {
    const allowExit = onRootBackCallback();
    return allowExit ? 'exit' : 'handled';
  }

  return 'exit';
}

/**
 * Pushes a real URL hash history entry on Web/PWA directly from a user click gesture
 * so Chromium's anti-history-hijacking intervention never skips it on Back press.
 */
export function pushNavHistory(routeKey: string): void {
  if (typeof window === 'undefined' || isNativePlatform()) return;
  try {
    const clean = routeKey
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^\/+|\/+$/g, '') || 'arena';
    const nextHash = `#${clean}`;
    if (window.location.hash !== nextHash) {
      window.history.pushState(
        { ffTourNav: 'page', key: clean, seq: historySeq++ },
        '',
        nextHash
      );
    } else {
      window.history.pushState(
        { ffTourNav: 'step', key: clean, seq: historySeq++ },
        '',
        `${nextHash}-${historySeq}`
      );
    }
  } catch {
    // Ignore history API errors inside sandboxed iframes
  }
}

function ensureWebHistoryAnchor(): void {
  if (typeof window === 'undefined' || isNativePlatform()) return;
  try {
    const st = window.history.state as { ffTourNav?: string } | null;
    if (!st || !st.ffTourNav) {
      window.history.replaceState({ ffTourNav: 'anchor', seq: 0 }, '', '#arena');
      window.history.pushState({ ffTourNav: 'active', seq: historySeq++ }, '', '#home');
    }
  } catch {
    // Ignore history API errors
  }
}

function handlePopState(): void {
  if (isNativePlatform()) return;
  if (suppressNextPop > 0) {
    suppressNextPop -= 1;
    return;
  }

  const outcome = executeBackAction();
  if (outcome === 'handled') {
    // Keep at least one guard entry behind current view if user popped to anchor
    try {
      const st = window.history.state as { ffTourNav?: string } | null;
      if (!st || st.ffTourNav === 'anchor') {
        window.history.pushState(
          { ffTourNav: 'active', seq: historySeq++ },
          '',
          `#home-${historySeq}`
        );
      }
    } catch {
      // Ignore
    }
  }
}

export function initBackNavigation(onRootBack: RootBackHandler): () => void {
  if (typeof window === 'undefined') return () => {};
  onRootBackCallback = onRootBack;

  // Expose synchronous native Android back bridge (called from MainActivity OnBackPressedCallback)
  window.__ffTourHandleBack = () => executeBackAction();

  if (!isNativePlatform()) {
    ensureWebHistoryAnchor();
    if (!webListenerInitialized) {
      window.addEventListener('popstate', handlePopState);
      webListenerInitialized = true;
    }
  }

  return () => {
    if (onRootBackCallback === onRootBack) {
      onRootBackCallback = null;
    }
  };
}

export function rearmBackGuard(): void {
  if (typeof window === 'undefined' || isNativePlatform()) return;
  try {
    const st = window.history.state as { ffTourNav?: string } | null;
    if (!st || st.ffTourNav === 'anchor') {
      window.history.pushState(
        { ffTourNav: 'active', seq: historySeq++ },
        '',
        `#home-${historySeq}`
      );
    }
  } catch {
    // Ignore
  }
}

/**
 * Registers a priority-ordered LIFO back-button handler while `enabled` is true.
 * Priority levels:
 *   10 = main bottom tabs
 *   20 = Arena sub-views (matches -> subcategory -> home) / Admin sections
 *   30 = floating popovers / tips
 *   35 = slide-out drawers (notifications)
 *   45 = modals, sheets, join wizard steps, chat
 *   50 = global prompts (welcome popup, notif prompt)
 *   60 = full-screen preview overlays
 */
export function useBackHandler(enabled: boolean, handler: () => void, priority = 45): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const id = nextEntryId++;
    stack.push({ id, priority, handler: () => handlerRef.current() });

    return () => {
      const idx = stack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        stack.splice(idx, 1);
      }
    };
  }, [enabled, priority]);
}
