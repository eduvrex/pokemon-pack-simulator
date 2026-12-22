import type { CollectionEntry, CollectionState, OpenedPack } from "../types";

const STORAGE_KEY = "pokemon-pack-sim.collection.v1";

const emptyState = (): CollectionState => ({
  entries: {},
  history: []
});

// Stored data can be hand-edited, truncated or from an older build, so everything
// read back is checked before the UI touches it.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCollectionEntry(key: string, value: unknown): value is CollectionEntry {
  return (
    isRecord(value) &&
    typeof value.cardId === "string" &&
    typeof value.finish === "string" &&
    key === `${value.cardId}:${value.finish}` &&
    typeof value.count === "number" &&
    Number.isInteger(value.count) &&
    value.count > 0
  );
}

function isOpenedPack(value: unknown): value is OpenedPack {
  return isRecord(value) && Array.isArray(value.cards);
}

export function loadCollectionState(): CollectionState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return emptyState();
    }

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return emptyState();
    }

    const entries: Record<string, CollectionEntry> = {};
    if (isRecord(parsed.entries)) {
      for (const [key, value] of Object.entries(parsed.entries)) {
        if (isCollectionEntry(key, value)) {
          entries[key] = value;
        }
      }
    }

    return {
      entries,
      history: Array.isArray(parsed.history) ? parsed.history.filter(isOpenedPack) : []
    };
  } catch {
    return emptyState();
  }
}

export function saveCollectionState(state: CollectionState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or blocked (for example, some private-browsing modes).
    // The collection then lasts only for this page visit instead of crashing the app.
  }
}

export function clearCollectionState(): CollectionState {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Same as saveCollectionState: nothing to clear if storage is unavailable.
  }
  return emptyState();
}

export function recordOpenedPack(
  existing: CollectionState,
  openedPack: OpenedPack
): CollectionState {
  const next = {
    entries: { ...existing.entries },
    history: [openedPack, ...existing.history].slice(0, 60)
  };

  for (const opened of openedPack.cards) {
    const key = `${opened.card.id}:${opened.finish}`;
    const current = next.entries[key];
    next.entries[key] = current
      ? {
          ...current,
          count: current.count + 1,
          lastOpenedAt: openedPack.openedAt
        }
      : {
          key,
          cardId: opened.card.id,
          finish: opened.finish,
          count: 1,
          firstOpenedAt: openedPack.openedAt,
          lastOpenedAt: openedPack.openedAt
        };
  }

  return next;
}
