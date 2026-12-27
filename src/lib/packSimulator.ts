import type {
  CardDataset,
  CardFinish,
  CardRarity,
  OpenedCard,
  OpenedPack,
  PokemonCard,
  ProductId,
  ReverseHoloPattern
} from "../types";

export const hitWeights: Array<{ rarity: CardRarity; weight: number }> = [
  { rarity: "Rare", weight: 0.5908 },
  { rarity: "Double Rare", weight: 0.2 },
  { rarity: "Illustration Rare", weight: 1 / 9 },
  { rarity: "Ultra Rare", weight: 1 / 21 },
  { rarity: "Mega Attack Rare", weight: 1 / 29 },
  { rarity: "Special Illustration Rare", weight: 1 / 70 },
  { rarity: "Mega Hyper Rare", weight: 1 / 540 }
];

const holoRareNames = new Set([
  "Erika's Victreebel",
  "Entei",
  "Tapu Koko",
  "Team Rocket's Exeggutor",
  "Mismagius",
  "Hop's Trevenant",
  "Spectrier",
  "Groudon",
  "Coalossal",
  "Okidogi",
  "Team Rocket's Honchkrow",
  "Hoopa",
  "Pecharunt",
  "Kingambit",
  "N's Zekrom",
  "Rayquaza",
  "Larry's Staraptor"
]);

const reversePatternOverrides: Partial<Record<string, ReverseHoloPattern>> = {
  Wurmple: "love-ball",
  Silcoon: "love-ball",
  Beautifly: "love-ball",
  Cascoon: "love-ball",
  Dustox: "love-ball"
};

type PoolMap = Record<CardRarity, PokemonCard[]>;

// Reverse-holo slots only draw these rarities, so chase rarities come from the hit slot alone.
const reverseRarities: CardRarity[] = ["Common", "Uncommon", "Rare"];

function createRng(seed = Math.random()) {
  let value = Math.floor(seed * 2147483647);
  if (value <= 0) {
    value += 2147483646;
  }

  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function sampleUnique<T>(items: T[], count: number, random: () => number): T[] {
  if (items.length === 0) {
    return [];
  }

  const copy = [...items];
  const chosen: T[] = [];
  const target = Math.min(count, items.length);

  for (let index = 0; index < target; index += 1) {
    const pickedIndex = Math.floor(random() * copy.length);
    chosen.push(copy[pickedIndex]);
    copy.splice(pickedIndex, 1);
  }

  while (chosen.length < count) {
    chosen.push(items[Math.floor(random() * items.length)]);
  }

  return chosen;
}

function sampleUniqueCards(
  primary: PokemonCard[],
  fallback: PokemonCard[],
  count: number,
  random: () => number,
  usedIds: Set<string>
): PokemonCard[] {
  const chosen: PokemonCard[] = [];

  const pickFrom = (items: PokemonCard[]) => {
    const available = items.filter((card) => !usedIds.has(card.id));
    if (available.length === 0) {
      return null;
    }

    const picked = available[Math.floor(random() * available.length)];
    usedIds.add(picked.id);
    return picked;
  };

  while (chosen.length < count) {
    const next = pickFrom(primary) ?? pickFrom(fallback);
    if (!next) {
      break;
    }
    chosen.push(next);
  }

  if (chosen.length < count) {
    const refill = sampleUnique(fallback.length > 0 ? fallback : primary, count - chosen.length, random);
    for (const card of refill) {
      chosen.push(card);
    }
  }

  return chosen;
}

function weightedRarity(random: () => number): CardRarity {
  const totalWeight = hitWeights.reduce((sum, item) => sum + item.weight, 0);
  let cursor = random() * totalWeight;

  for (const item of hitWeights) {
    cursor -= item.weight;
    if (cursor <= 0) {
      return item.rarity;
    }
  }

  return "Rare";
}

function buildPools(cards: PokemonCard[]): PoolMap {
  return cards.reduce(
    (map, card) => {
      map[card.rarity].push(card);
      return map;
    },
    {
      Common: [],
      Uncommon: [],
      Rare: [],
      "Double Rare": [],
      "Illustration Rare": [],
      "Ultra Rare": [],
      "Mega Attack Rare": [],
      "Special Illustration Rare": [],
      "Mega Hyper Rare": []
    } as PoolMap
  );
}

function isExCard(card: PokemonCard) {
  return card.name.endsWith(" ex") || card.subtypes.includes("ex");
}

/** Scraped names use a typographic apostrophe (’); the lookup tables use a plain one. */
function plainName(card: PokemonCard) {
  return card.name.replace(/\u2019/g, "'");
}

function isTeamRocketsCard(card: PokemonCard) {
  return plainName(card).startsWith("Team Rocket's ");
}

export function isHoloRare(card: PokemonCard) {
  return card.rarity === "Rare" && holoRareNames.has(plainName(card));
}

function reversePatternForCard(card: PokemonCard): ReverseHoloPattern | null {
  if (card.supertype === "Trainer" || card.supertype === "Energy") {
    return "plain";
  }

  if (card.supertype !== "Pokemon" || isExCard(card)) {
    return null;
  }

  if (isTeamRocketsCard(card)) {
    return "team-rocket-r";
  }

  return reversePatternOverrides[plainName(card)] ?? "poke-ball";
}

function reverseFinishFromPattern(pattern: ReverseHoloPattern): CardFinish {
  switch (pattern) {
    case "plain":
      return "plain-reverse-holo";
    case "energy":
      return "energy-reverse-holo";
    case "poke-ball":
      return "poke-ball-reverse-holo";
    case "love-ball":
      return "love-ball-reverse-holo";
    case "friend-ball":
      return "friend-ball-reverse-holo";
    case "quick-ball":
      return "quick-ball-reverse-holo";
    case "dusk-ball":
      return "dusk-ball-reverse-holo";
    case "team-rocket-r":
      return "team-rocket-r-reverse-holo";
  }
}

function reverseFinishOptions(card: PokemonCard): CardFinish[] {
  if (card.supertype === "Trainer" || card.supertype === "Energy") {
    return ["plain-reverse-holo"];
  }

  if (card.supertype !== "Pokemon" || isExCard(card)) {
    return [];
  }

  const pattern = reversePatternForCard(card);
  if (!pattern) {
    return [];
  }

  return ["energy-reverse-holo", reverseFinishFromPattern(pattern)];
}

function pickFromRarity(
  pools: PoolMap,
  allCards: PokemonCard[],
  rarity: CardRarity,
  random: () => number,
  usedIds?: Set<string>
): PokemonCard {
  if (rarity === "Rare") {
    const holoRarePool = allCards.filter(
      (card) => isHoloRare(card) && (!usedIds || !usedIds.has(card.id))
    );
    if (holoRarePool.length > 0) {
      const picked = holoRarePool[Math.floor(random() * holoRarePool.length)];
      usedIds?.add(picked.id);
      return picked;
    }
  }

  const exactPool = pools[rarity].filter((card) => (!usedIds ? true : !usedIds.has(card.id)));
  if (exactPool.length > 0) {
    const picked = exactPool[Math.floor(random() * exactPool.length)];
    usedIds?.add(picked.id);
    return picked;
  }

  const fallbackOrder: CardRarity[] = [
    "Rare",
    "Uncommon",
    "Common",
    "Double Rare",
    "Illustration Rare",
    "Ultra Rare",
    "Mega Attack Rare",
    "Special Illustration Rare",
    "Mega Hyper Rare"
  ];

  for (const fallback of fallbackOrder) {
    const fallbackPool = pools[fallback].filter((card) => (!usedIds ? true : !usedIds.has(card.id)));
    if (fallbackPool.length > 0) {
      const picked = fallbackPool[Math.floor(random() * fallbackPool.length)];
      usedIds?.add(picked.id);
      return picked;
    }
  }

  throw new Error("No card pool available.");
}

function finishForRarity(rarity: CardRarity): CardFinish {
  switch (rarity) {
    case "Rare":
      return "holo-rare";
    case "Double Rare":
    case "Illustration Rare":
      return "holo";
    case "Ultra Rare":
    case "Mega Attack Rare":
    case "Special Illustration Rare":
    case "Mega Hyper Rare":
      return "textured-holo";
    case "Common":
    case "Uncommon":
      return "plain-reverse-holo";
  }
}

// Prefer locally downloaded images (scraper run with --with-images), otherwise
// fall back to the remote image URL recorded in cards.json.
function getImagePath(card: PokemonCard) {
  if (card.localImagePath) {
    return card.localImagePath;
  }
  if (card.imagePath) {
    return card.imagePath;
  }
  if (card.imageUrl) {
    return card.imageUrl;
  }
  return undefined;
}

export function normalizeDataset(dataset: CardDataset): CardDataset {
  return {
    ...dataset,
    cards: dataset.cards.map((card) => ({
      ...card,
      imagePath: getImagePath(card),
      reverseHoloPattern: reversePatternForCard(card) ?? undefined
    }))
  };
}

// Pass a seed in [0, 1) to make the pulls reproducible; omit it for a random pack.
export function generatePack(
  dataset: CardDataset,
  packNumber: number,
  productId: ProductId,
  seed: number = Math.random()
): OpenedPack {
  const random = createRng(seed);
  const pools = buildPools(dataset.cards);
  const usedIds = new Set<string>();
  const commonPokemon = pools.Common.filter((card) => card.supertype === "Pokemon");
  const uncommonPokemon = pools.Uncommon.filter((card) => card.supertype === "Pokemon");
  const uncommonUtility = pools.Uncommon.filter((card) => card.supertype !== "Pokemon");
  const reverseCards = dataset.cards.filter((card) => reverseRarities.includes(card.rarity));
  const reversePokemonPool = reverseCards.filter(
    (card) => card.supertype === "Pokemon" && reverseFinishOptions(card).length > 0
  );
  const reverseSupportPool = reverseCards.filter(
    (card) => card.supertype !== "Pokemon" && reverseFinishOptions(card).length > 0
  );
  const commons = sampleUniqueCards(commonPokemon, pools.Common, 4, random, usedIds);
  const uncommonLead = sampleUniqueCards(uncommonPokemon, pools.Uncommon, 2, random, usedIds);
  const uncommonUtilitySlot = sampleUniqueCards(
    uncommonUtility,
    uncommonPokemon.length > 0 ? uncommonPokemon : pools.Uncommon,
    1,
    random,
    usedIds
  );
  const reverseOne = sampleUniqueCards(reversePokemonPool, reverseCards, 1, random, usedIds)[0];
  const reverseTwoPool =
    random() > 0.72 && reverseSupportPool.length > 0 ? reverseSupportPool : reversePokemonPool;
  const reverseTwo = sampleUniqueCards(reverseTwoPool, reverseCards, 1, random, usedIds)[0];
  const hitRarity = weightedRarity(random);
  const hit = pickFromRarity(pools, dataset.cards, hitRarity, random, usedIds);

  const cards: OpenedCard[] = [
    ...commons.map((card, index) => ({
      card,
      finish: "normal" as CardFinish,
      slotLabel: `Pokemon Common ${index + 1}`
    })),
    ...uncommonLead.map((card, index) => ({
      card,
      finish: "normal" as CardFinish,
      slotLabel: `Pokemon Uncommon ${index + 1}`
    })),
    ...uncommonUtilitySlot.map((card) => ({
      card,
      finish: "normal" as CardFinish,
      slotLabel: card.supertype === "Pokemon" ? "Flex Uncommon" : "Utility Uncommon"
    })),
    {
      card: reverseOne,
      finish:
        reverseFinishOptions(reverseOne)[
          Math.floor(random() * reverseFinishOptions(reverseOne).length)
        ] ?? "plain-reverse-holo",
      slotLabel: "Foil 1"
    },
    {
      card: reverseTwo,
      finish:
        reverseFinishOptions(reverseTwo)[
          Math.floor(random() * reverseFinishOptions(reverseTwo).length)
        ] ?? "plain-reverse-holo",
      slotLabel: "Foil 2"
    },
    {
      card: hit,
      finish: finishForRarity(hit.rarity),
      slotLabel: "Foil 3"
    }
  ];

  return {
    id: `${productId}-${Date.now()}-${packNumber}-${Math.round(random() * 1e5)}`,
    packNumber,
    cards,
    productId,
    openedAt: new Date().toISOString()
  };
}
