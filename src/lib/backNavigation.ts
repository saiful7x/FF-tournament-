import { useEffect, useRef } from 'react';

type BackEntry = {
  id: number;
  priority: number;
  handler: () => void;
};

let nextEntryId = 1;
let initialized = false;
let suppressNextPop = 0;
const stack: BackEntry[] = [];
let onRootBackCallback: (() => void) | null = null;

function ensureHistoryAnchor() {
  if (typeof window === 'undefined') return;
  const st = window.history.state as { ffTourNav?: string } | null;
  if (!st || st.ffTourNav !== 'anchor') {
    window.history.replaceState({ ffTourNav: 'anchor' }, '');
    window.history.pushState({ ffTourNav: 'active' }, '');
  }
}

function pickTopEntry(): BackEntry | null {
  if (stack.length === 0) return null;
  let best = stack[0];
  for (let i = 1; i < stack.length; i += 1) {
    const candidate = stack[i];
    if (candidate.priority > best.priority || (candidate.priority === best.priority && candidate.id > best.id)) {
      best = candidate;
    }
  }
  return best;
}

function handlePopState() {
  if (suppressNextPop > 0) {
    suppressNextPop -= 1;
    return;
  }

  const top = pickTopEntry();
  if (top) {
    // Re-arm history guard so the NEXT phone back press also triggers popstate inside the app
    window.history.pushState({ ffTourNav: 'active' }, '');
    top.handler();
    return;
  }

  // At root screen: notify listener (double-back exit guard) and re-arm unless user double-taps
  if (onRootBackCallback) {
    onRootBackCallback();
  }
}

export function initBackNavigation(onRootBack: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  onRootBackCallback = onRootBack;
  ensureHistoryAnchor();

  if (!initialized) {
    window.addEventListener('popstate', handlePopState);
    initialized = true;
  }

  return () => {
    if (onRootBackCallback === onRootBack) {
      onRootBackCallback = null;
    }
  };
}

export function rearmBackGuard() {
  if (typeof window === 'undefined') return;
  const st = window.history.state as { ffTourNav?: string } | null;
  if (!st || st.ffTourNav !== 'active') {
    window.history.pushState({ ffTourNav: 'active' }, '');
  }
}

/**
 * Registers a priority-ordered LIFO back-button handler while `enabled` is true.
 * Default priority is 40 (modals/overlays), so modals automatically take precedence
 * over tabs (10), sub-views (20), and drawers (30).
 */
export function useBackHandler(enabled: boolean, handler: () => void, priority = 40) {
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
