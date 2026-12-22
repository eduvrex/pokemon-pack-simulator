// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cardsJson from "../public/data/ascended-heroes/cards.json";
import App from "./App";
import type { CardDataset, CardFinish, CollectionEntry, CollectionState, PokemonCard } from "./types";

const COLLECTION_KEY = "pokemon-pack-sim.collection.v1";
const dataset = cardsJson as unknown as CardDataset;

function cardNamed(name: string): PokemonCard {
  const card = dataset.cards.find((item) => item.name === name);
  if (!card) throw new Error(`Missing test card ${name}`);
  return card;
}

function entryFor(card: PokemonCard, finish: CardFinish): CollectionEntry {
  return {
    key: `${card.id}:${finish}`,
    cardId: card.id,
    finish,
    count: 1,
    firstOpenedAt: "2026-01-01T00:00:00.000Z",
    lastOpenedAt: "2026-01-01T00:00:00.000Z"
  };
}

function seedCollection(entries: CollectionEntry[]) {
  const state: CollectionState = {
    entries: Object.fromEntries(entries.map((entry) => [entry.key, entry])),
    history: []
  };
  window.localStorage.setItem(COLLECTION_KEY, JSON.stringify(state));
}

/** A pointer event with a position, dispatched as the browser would for a mouse. */
function pointer(type: string, clientX: number) {
  return new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
}

const stage = () => document.querySelector("section.stage") as HTMLElement;
const overlay = () => document.querySelector(".reveal-overlay");
const revealCounter = () => document.querySelector(".overlay-meta span:last-child")?.textContent;
const vaultNames = () =>
  Array.from(document.querySelectorAll(".vault-card strong")).map((node) => node.textContent);

/** Renders the app with the full card set, as if cards.json had loaded. */
async function renderApp() {
  render(<App />);
  await screen.findByText(/\/ 295 unique/);
}

function beginAndRipOnePack() {
  fireEvent.click(screen.getByRole("button", { name: "Begin opening" }));
  // The floating pack and the "Open pack" button share a name; either one opens the pack.
  fireEvent.click(screen.getAllByRole("button", { name: "Open pack" })[0]);
}

function revealWholePack() {
  beginAndRipOnePack();
  fireEvent.click(screen.getByRole("button", { name: "Reveal all" }));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => dataset }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("vault", () => {
  it("search filters the vault as you type", async () => {
    seedCollection([
      entryFor(cardNamed("Erika’s Oddish"), "normal"),
      entryFor(cardNamed("N’s Zekrom"), "holo-rare")
    ]);
    await renderApp();
    await waitFor(() => expect(vaultNames()).toHaveLength(2));

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zekrom" } });
    expect(vaultNames()).toEqual(["N’s Zekrom"]);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    expect(vaultNames()).toHaveLength(2);
  });

  it("rarity filter narrows the vault", async () => {
    seedCollection([
      entryFor(cardNamed("Erika’s Oddish"), "normal"),
      entryFor(cardNamed("N’s Zekrom"), "holo-rare")
    ]);
    await renderApp();
    await waitFor(() => expect(vaultNames()).toHaveLength(2));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Common" } });
    expect(vaultNames()).toEqual(["Erika’s Oddish"]);
  });
});

describe("reveal", () => {
  it("a click on the card advances the reveal by one card", async () => {
    await renderApp();
    beginAndRipOnePack();
    expect(revealCounter()).toBe("1 / 10");

    fireEvent.click(document.querySelector(".overlay-card-shell") as HTMLElement);

    expect(revealCounter()).toBe("2 / 10");
  });

  it("a mouse swipe advances the reveal by exactly one card", async () => {
    await renderApp();
    beginAndRipOnePack();
    const shell = document.querySelector(".overlay-card-shell") as HTMLElement;

    // Desktop browsers send pointerup and then a click to the same element when a
    // drag is released over the card, so the swipe and the click both arrive here.
    fireEvent(shell, pointer("pointerdown", 100));
    fireEvent(shell, pointer("pointermove", 300));
    fireEvent(shell, pointer("pointerup", 300));
    fireEvent.click(shell);

    expect(revealCounter()).toBe("2 / 10");
  });

  it("the card image is not draggable, or the browser would cancel a mouse swipe", async () => {
    await renderApp();
    beginAndRipOnePack();
    const image = document.querySelector(".overlay-card-shell img");
    expect(image?.getAttribute("draggable")).toBe("false");
  });
});

describe("keyboard", () => {
  it("Enter on a focused button activates that button, not the global reveal", async () => {
    await renderApp();
    revealWholePack();

    const endSession = within(stage()).getByRole("button", { name: "End session" });
    endSession.focus();
    fireEvent.keyDown(endSession, { key: "Enter" });

    expect(overlay()).toBeNull();
  });

  it("Enter on a pull tile opens that card in the lightbox", async () => {
    await renderApp();
    revealWholePack();

    const tile = document.querySelector(".pull-tile") as HTMLElement;
    tile.focus();
    fireEvent.keyDown(tile, { key: "Enter" });

    expect(document.querySelector(".card-lightbox")).not.toBeNull();
    expect(overlay()).toBeNull();
  });

  it("pack shortcuts do nothing while the card lightbox is open", async () => {
    await renderApp();
    revealWholePack();

    fireEvent.click(document.querySelector(".pull-tile") as HTMLElement);
    expect(document.querySelector(".card-lightbox")).not.toBeNull();

    fireEvent.keyDown(document.body, { key: "Enter" });

    expect(overlay()).toBeNull();
  });
});

describe("accessibility", () => {
  it("gives every card image its name, rarity and number", async () => {
    await renderApp();
    revealWholePack();

    const images = screen.getAllByRole("img");
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
      expect((image as HTMLImageElement).alt).toMatch(/^.+, .+, ASC \d{3}$/);
    }
  });

  it("announces the finished pack in a live region", async () => {
    await renderApp();
    revealWholePack();

    const status = within(stage()).getByRole("status");
    expect(status.textContent).toMatch(/^Pack 1 opened\. Best hit: .+, .+, .+\.$/);
  });

  it("labels the search box and the rarity filter", async () => {
    await renderApp();

    expect(screen.getByRole("searchbox", { name: "Search your collection" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Filter by rarity" })).toBeTruthy();
  });

  it("marks the selected product as pressed", async () => {
    await renderApp();

    expect(screen.getByRole("button", { name: /Elite Trainer Box/ }).getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(screen.getByRole("button", { name: /Single Pack/ }).getAttribute("aria-pressed")).toBe(
      "false"
    );
  });

  it("moves focus into the reveal and into the card lightbox", async () => {
    await renderApp();
    beginAndRipOnePack();

    expect(screen.getByRole("dialog", { name: "Pack reveal" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Next card");

    fireEvent.click(screen.getByRole("button", { name: "Reveal all" }));
    fireEvent.click(document.querySelector(".pull-tile") as HTMLElement);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  });
});
