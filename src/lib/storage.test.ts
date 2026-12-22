// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionEntry, CollectionState, OpenedPack, PokemonCard } from "../types";
import {
  clearCollectionState,
  loadCollectionState,
  recordOpenedPack,
  saveCollectionState
} from "./storage";

const STORAGE_KEY = "pokemon-pack-sim.collection.v1";

const card: PokemonCard = {
  id: "asc-001",
  name: "Erika’s Oddish",
  setCode: "ASC",
  setName: "Ascended Heroes",
  number: "001",
  rarity: "Common",
  supertype: "Pokemon",
  subtypes: ["Basic"],
  pokemonTypes: ["Grass"]
};

const validEntry: CollectionEntry = {
  key: "asc-001:normal",
  cardId: "asc-001",
  finish: "normal",
  count: 2,
  firstOpenedAt: "2026-01-01T00:00:00.000Z",
  lastOpenedAt: "2026-01-02T00:00:00.000Z"
};

function makePack(id: string, packNumber = 1): OpenedPack {
  return {
    id,
    packNumber,
    productId: "single-pack",
    openedAt: "2026-01-01T00:00:00.000Z",
    cards: [{ card, finish: "normal", slotLabel: "Pokemon Common 1" }]
  };
}

function stored(value: unknown) {
  window.localStorage.setItem(STORAGE_KEY, typeof value === "string" ? value : JSON.stringify(value));
}

describe("loadCollectionState", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("returns an empty collection when nothing is stored", () => {
    expect(loadCollectionState()).toEqual({ entries: {}, history: [] });
  });

  it("returns what was saved", () => {
    const state: CollectionState = {
      entries: { [validEntry.key]: validEntry },
      history: [makePack("pack-1")]
    };
    saveCollectionState(state);

    expect(loadCollectionState()).toEqual(state);
  });

  it("returns an empty collection for invalid JSON", () => {
    stored("{not json");

    expect(loadCollectionState()).toEqual({ entries: {}, history: [] });
  });

  it.each([["null"], ["42"], ['"text"'], ["[]"], ["true"]])(
    "returns an empty collection when the stored value is %s",
    (raw) => {
      stored(raw);

      expect(loadCollectionState()).toEqual({ entries: {}, history: [] });
    }
  );

  it("fills in missing fields", () => {
    stored({});

    expect(loadCollectionState()).toEqual({ entries: {}, history: [] });
  });

  it("replaces a non-array history with an empty list", () => {
    stored({ entries: {}, history: "nope" });

    expect(loadCollectionState().history).toEqual([]);
  });

  it("replaces a non-object entries value with an empty object", () => {
    stored({ entries: "nope", history: [] });

    expect(loadCollectionState().entries).toEqual({});
  });

  it("drops entries that are not valid collection records", () => {
    stored({
      entries: {
        [validEntry.key]: validEntry,
        "null-entry": null,
        "text-entry": "oops",
        "missing-count": { cardId: "asc-002", finish: "normal" },
        "bad-count": { ...validEntry, key: "bad", count: "3" }
      },
      history: []
    });

    expect(Object.keys(loadCollectionState().entries)).toEqual([validEntry.key]);
  });

  it("drops history items that are not packs", () => {
    const pack = makePack("pack-1");
    stored({ entries: {}, history: [pack, null, 7, { notCards: true }] });

    expect(loadCollectionState().history).toEqual([pack]);
  });

  it("returns an empty collection when localStorage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });

    expect(loadCollectionState()).toEqual({ entries: {}, history: [] });
  });
});

describe("saveCollectionState", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("writes the state as JSON under the versioned key", () => {
    saveCollectionState({ entries: {}, history: [] });

    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null")).toEqual({
      entries: {},
      history: []
    });
  });

  it("does not throw when the browser refuses the write (storage full or blocked)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota exceeded", "QuotaExceededError");
    });

    expect(() => saveCollectionState({ entries: {}, history: [] })).not.toThrow();
  });
});

describe("clearCollectionState", () => {
  beforeEach(() => window.localStorage.clear());

  it("removes the stored collection and returns an empty one", () => {
    saveCollectionState({ entries: { [validEntry.key]: validEntry }, history: [] });

    expect(clearCollectionState()).toEqual({ entries: {}, history: [] });
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe("recordOpenedPack", () => {
  const empty: CollectionState = { entries: {}, history: [] };

  it("counts repeat pulls of the same card and finish", () => {
    const once = recordOpenedPack(empty, makePack("pack-1"));
    const twice = recordOpenedPack(once, makePack("pack-2", 2));

    expect(twice.entries["asc-001:normal"]).toMatchObject({ count: 2, cardId: "asc-001" });
  });

  it("keeps different finishes of the same card as separate entries", () => {
    const pack = makePack("pack-1");
    const foil: OpenedPack = {
      ...pack,
      cards: [{ card, finish: "holo", slotLabel: "Foil 3" }]
    };

    const state = recordOpenedPack(recordOpenedPack(empty, pack), foil);

    expect(Object.keys(state.entries).sort()).toEqual(["asc-001:holo", "asc-001:normal"]);
  });

  it("keeps the newest 60 packs in history", () => {
    let state = empty;
    for (let index = 1; index <= 65; index += 1) {
      state = recordOpenedPack(state, makePack(`pack-${index}`, index));
    }

    expect(state.history).toHaveLength(60);
    expect(state.history[0].id).toBe("pack-65");
    expect(state.history[59].id).toBe("pack-6");
  });

  it("does not mutate the state it was given", () => {
    const before = recordOpenedPack(empty, makePack("pack-1"));
    const snapshot = JSON.stringify(before);

    recordOpenedPack(before, makePack("pack-2", 2));

    expect(JSON.stringify(before)).toBe(snapshot);
  });
});
