import type { CollectionState, OpenedPack } from "../types";

const STORAGE_KEY = "pokemon-pack-sim.collection.v1";

const emptyState = (): CollectionState => ({
  entries: {},
  history: []
});

export function loadCollectionState(): CollectionState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return emptyState();
    }

    const parsed = JSON.parse(raw) as CollectionState;
    return {
      entries: parsed.entries ?? {},
      history: Array.isArray(parsed.history) ? parsed.history : []
    };
  } catch {
    return emptyState();
  }
}

export function saveCollectionState(state: CollectionState) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function clearCollectionState(): CollectionState {
  window.localStorage.removeItem(STORAGE_KEY);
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
