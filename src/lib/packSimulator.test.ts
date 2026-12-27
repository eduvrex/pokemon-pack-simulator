import { describe, expect, it } from "vitest";
import cardsJson from "../../public/data/ascended-heroes/cards.json";
import { products } from "../data/products";
import type { CardDataset, CardRarity, OpenedPack, PokemonCard, ProductId } from "../types";
import { generatePack, hitWeights, isHoloRare, normalizeDataset } from "./packSimulator";

const CARDS_PER_PACK = 10;
const HIT_RARITIES = hitWeights.map((item) => item.rarity);
const dataset = normalizeDataset(cardsJson as unknown as CardDataset);

/** Deterministic seeds in [0, 1), so every run of the suite sees the same packs. */
function seedStream(start: number) {
  let state = start >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function openPacks(count: number, productId: ProductId, startSeed = 1): OpenedPack[] {
  const nextSeed = seedStream(startSeed);
  return Array.from({ length: count }, (_, index) =>
    generatePack(dataset, index + 1, productId, nextSeed())
  );
}

function expectedFinishForHit(rarity: CardRarity) {
  switch (rarity) {
    case "Rare":
      return "holo-rare";
    case "Double Rare":
    case "Illustration Rare":
      return "holo";
    default:
      return "textured-holo";
  }
}

function makeCard(overrides: Partial<PokemonCard>): PokemonCard {
  return {
    id: "test-1",
    name: "Test Card",
    setCode: "ASC",
    setName: "Ascended Heroes",
    number: "001",
    rarity: "Common",
    supertype: "Pokemon",
    subtypes: ["Basic"],
    pokemonTypes: ["Grass"],
    ...overrides
  };
}

describe("products", () => {
  it.each(products.map((product) => [product.name, product] as const))(
    "%s yields its configured number of packs, each with 10 cards",
    (_name, product) => {
      const packs = openPacks(product.packCount, product.id, 7);

      expect(packs).toHaveLength(product.packCount);
      for (const pack of packs) {
        expect(pack.productId).toBe(product.id);
        expect(pack.cards).toHaveLength(CARDS_PER_PACK);
      }
      expect(packs.reduce((total, pack) => total + pack.cards.length, 0)).toBe(
        product.packCount * CARDS_PER_PACK
      );
    }
  );

  it("has unique ids and positive whole pack counts", () => {
    const ids = products.map((product) => product.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const product of products) {
      expect(Number.isInteger(product.packCount)).toBe(true);
      expect(product.packCount).toBeGreaterThan(0);
    }
  });
});

describe("slot rules", () => {
  it("fills every pack with the same slots in the same order", () => {
    for (const pack of openPacks(500, "elite-trainer-box", 11)) {
      const labels = pack.cards.map((opened) => opened.slotLabel);
      expect(labels.slice(0, 4)).toEqual([
        "Pokemon Common 1",
        "Pokemon Common 2",
        "Pokemon Common 3",
        "Pokemon Common 4"
      ]);
      expect(labels.slice(4, 6)).toEqual(["Pokemon Uncommon 1", "Pokemon Uncommon 2"]);
      expect(["Flex Uncommon", "Utility Uncommon"]).toContain(labels[6]);
      expect(labels.slice(7)).toEqual(["Foil 1", "Foil 2", "Foil 3"]);
    }
  });

  it("only draws Common cards for the common slots and Uncommon cards for the uncommon slots", () => {
    for (const pack of openPacks(1000, "elite-trainer-box", 23)) {
      pack.cards.slice(0, 4).forEach((opened) => {
        expect(opened.card.rarity).toBe("Common");
        expect(opened.finish).toBe("normal");
      });
      pack.cards.slice(4, 7).forEach((opened) => {
        expect(opened.card.rarity).toBe("Uncommon");
        expect(opened.finish).toBe("normal");
      });
    }
  });

  it("only draws the hit slot from the weighted hit rarities, with the matching finish", () => {
    for (const pack of openPacks(2000, "elite-trainer-box", 31)) {
      const hit = pack.cards[9];
      expect(HIT_RARITIES).toContain(hit.card.rarity);
      expect(hit.finish).toBe(expectedFinishForHit(hit.card.rarity));
    }
  });

  it("never puts the same card twice in one pack", () => {
    for (const pack of openPacks(2000, "elite-trainer-box", 43)) {
      const ids = pack.cards.map((opened) => opened.card.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("never puts an ex Pokémon in a reverse-holo slot", () => {
    for (const pack of openPacks(2000, "elite-trainer-box", 59)) {
      for (const opened of pack.cards.slice(7, 9)) {
        const isEx = opened.card.name.endsWith(" ex") || opened.card.subtypes.includes("ex");
        expect(opened.card.supertype === "Pokemon" && isEx).toBe(false);
      }
    }
  });

  it("gives Trainer and Energy reverses a plain reverse-holo finish", () => {
    let checked = 0;
    for (const pack of openPacks(2000, "elite-trainer-box", 67)) {
      for (const opened of pack.cards.slice(7, 9)) {
        if (opened.card.supertype !== "Pokemon") {
          expect(opened.finish).toBe("plain-reverse-holo");
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("draws the reverse-holo slots only from Common, Uncommon and Rare cards", () => {
    const allowed: CardRarity[] = ["Common", "Uncommon", "Rare"];
    let checked = 0;
    for (const pack of openPacks(20_000, "elite-trainer-box", 71)) {
      for (const opened of pack.cards.slice(7, 9)) {
        expect(allowed).toContain(opened.card.rarity);
        checked += 1;
      }
    }
    expect(checked).toBe(40_000);
  });
});

describe("seeded generation", () => {
  const signature = (pack: OpenedPack) =>
    pack.cards.map((opened) => `${opened.slotLabel}:${opened.card.id}:${opened.finish}`);

  it("gives identical pulls for the same seed", () => {
    const first = generatePack(dataset, 1, "elite-trainer-box", 0.4242);
    const second = generatePack(dataset, 1, "elite-trainer-box", 0.4242);

    expect(signature(second)).toEqual(signature(first));
  });

  it("gives different pulls for different seeds", () => {
    const signatures = new Set<string>();
    for (let seed = 0; seed < 20; seed += 1) {
      signatures.add(signature(generatePack(dataset, 1, "elite-trainer-box", seed / 20)).join("|"));
    }

    expect(signatures.size).toBeGreaterThan(15);
  });

  it("still works without a seed", () => {
    const pack = generatePack(dataset, 1, "single-pack");

    expect(pack.cards).toHaveLength(CARDS_PER_PACK);
    expect(pack.productId).toBe("single-pack");
  });
});

describe("rarity rates", () => {
  it("keeps hit-slot rarity frequencies within tolerance over 20,000 packs", () => {
    const sampleSize = 20_000;
    const totalWeight = hitWeights.reduce((sum, item) => sum + item.weight, 0);
    const counts = new Map<CardRarity, number>();

    for (const pack of openPacks(sampleSize, "elite-trainer-box", 101)) {
      const rarity = pack.cards[9].card.rarity;
      counts.set(rarity, (counts.get(rarity) ?? 0) + 1);
    }

    for (const { rarity, weight } of hitWeights) {
      const expected = weight / totalWeight;
      const observed = (counts.get(rarity) ?? 0) / sampleSize;
      const standardError = Math.sqrt((expected * (1 - expected)) / sampleSize);
      // Four standard errors plus a 0.1-point floor for the very rare tiers.
      const tolerance = 4 * standardError + 0.001;

      expect(Math.abs(observed - expected), rarity).toBeLessThanOrEqual(tolerance);
    }
  }, 60_000);

  it("matches the hit-slot table for how often a pack contains each chase rarity over 100,000 packs", () => {
    // Only the hit slot can produce these rarities, so the share of packs that
    // contain one should equal the hit-slot weight. Rare is left out: reverse
    // slots can also hold a Rare, so its pack-level share is higher by design.
    const sampleSize = 100_000;
    const totalWeight = hitWeights.reduce((sum, item) => sum + item.weight, 0);
    const nextSeed = seedStream(303);
    const packsContaining = new Map<CardRarity, number>();

    for (let packNumber = 1; packNumber <= sampleSize; packNumber += 1) {
      const pack = generatePack(dataset, packNumber, "single-pack", nextSeed());
      const rarities = new Set(pack.cards.map((opened) => opened.card.rarity));
      for (const rarity of rarities) {
        packsContaining.set(rarity, (packsContaining.get(rarity) ?? 0) + 1);
      }
    }

    for (const { rarity, weight } of hitWeights) {
      if (rarity === "Rare") {
        continue;
      }
      const expected = weight / totalWeight;
      const observed = (packsContaining.get(rarity) ?? 0) / sampleSize;
      const standardError = Math.sqrt((expected * (1 - expected)) / sampleSize);
      // Four standard errors plus a 0.1-point floor for the very rare tiers.
      const tolerance = 4 * standardError + 0.001;

      expect(Math.abs(observed - expected), rarity).toBeLessThanOrEqual(tolerance);
    }
  }, 120_000);
});

describe("typographic apostrophes", () => {
  it("matches the holo-rare list with a curly apostrophe (’)", () => {
    expect(isHoloRare(makeCard({ name: "Erika’s Victreebel", rarity: "Rare" }))).toBe(true);
    expect(isHoloRare(makeCard({ name: "N’s Zekrom", rarity: "Rare" }))).toBe(true);
  });

  it("still matches the holo-rare list with a straight apostrophe", () => {
    expect(isHoloRare(makeCard({ name: "Erika's Victreebel", rarity: "Rare" }))).toBe(true);
  });

  it("only treats holo-rare names as holo when the card is a Rare", () => {
    expect(isHoloRare(makeCard({ name: "Erika’s Victreebel", rarity: "Double Rare" }))).toBe(false);
    expect(isHoloRare(makeCard({ name: "Erika’s Oddish", rarity: "Rare" }))).toBe(false);
  });

  it("gives Team Rocket Pokémon the R reverse for both apostrophe styles", () => {
    const [curly, straight] = normalizeDataset({
      ...dataset,
      cards: [
        makeCard({ id: "tr-curly", name: "Team Rocket’s Tarountula" }),
        makeCard({ id: "tr-straight", name: "Team Rocket's Tarountula" })
      ]
    }).cards;

    expect(curly.reverseHoloPattern).toBe("team-rocket-r");
    expect(straight.reverseHoloPattern).toBe("team-rocket-r");
  });

  it("gives every non-ex Team Rocket Pokémon in the set the R reverse", () => {
    const teamRocketPokemon = dataset.cards.filter(
      (card) =>
        card.name.startsWith("Team Rocket’s ") &&
        card.supertype === "Pokemon" &&
        !card.name.endsWith(" ex")
    );

    expect(teamRocketPokemon.length).toBeGreaterThan(0);
    for (const card of teamRocketPokemon) {
      expect(card.reverseHoloPattern, card.name).toBe("team-rocket-r");
    }
  });

  it("does not give the R reverse to Team Rocket Trainers or ex Pokémon", () => {
    const archer = normalizeDataset({
      ...dataset,
      cards: [makeCard({ name: "Team Rocket’s Archer", supertype: "Trainer" })]
    }).cards[0];
    const mewtwo = normalizeDataset({
      ...dataset,
      cards: [makeCard({ name: "Team Rocket’s Mewtwo ex" })]
    }).cards[0];

    expect(archer.reverseHoloPattern).toBe("plain");
    expect(mewtwo.reverseHoloPattern).toBeUndefined();
  });
});
