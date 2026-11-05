export type CardRarity =
  | "Common"
  | "Uncommon"
  | "Rare"
  | "Double Rare"
  | "Illustration Rare"
  | "Ultra Rare"
  | "Mega Attack Rare"
  | "Special Illustration Rare"
  | "Mega Hyper Rare";

export type CardFinish =
  | "normal"
  | "plain-reverse-holo"
  | "energy-reverse-holo"
  | "poke-ball-reverse-holo"
  | "love-ball-reverse-holo"
  | "friend-ball-reverse-holo"
  | "quick-ball-reverse-holo"
  | "dusk-ball-reverse-holo"
  | "team-rocket-r-reverse-holo"
  | "holo-rare"
  | "holo"
  | "textured-holo";

export type ReverseHoloPattern =
  | "plain"
  | "energy"
  | "poke-ball"
  | "love-ball"
  | "friend-ball"
  | "quick-ball"
  | "dusk-ball"
  | "team-rocket-r";

export type CardSupertype = "Pokemon" | "Trainer" | "Energy";

export type ProductId =
  | "single-pack"
  | "mini-tin"
  | "tech-sticker"
  | "ex-box"
  | "deluxe-pin"
  | "booster-bundle"
  | "elite-trainer-box"
  | "poster-collection"
  | "pokemon-center-etb";

export interface PokemonCard {
  id: string;
  name: string;
  setCode: string;
  setName: string;
  number: string;
  rarity: CardRarity;
  supertype: CardSupertype;
  subtypes: string[];
  pokemonTypes: string[];
  hp?: number;
  stage?: string;
  evolvesFrom?: string;
  illustrator?: string;
  regulationMark?: string;
  imagePath?: string;
  imageUrl?: string;
  localImagePath?: string;
  cardText?: string;
  typesLabel?: string;
  reverseHoloPattern?: ReverseHoloPattern;
}

export interface CardDataset {
  generatedAt: string;
  source: string;
  set: {
    id: string;
    name: string;
    code: string;
    mainSetSize: number;
    totalSetSize: number;
  };
  cards: PokemonCard[];
}

export interface ProductDefinition {
  id: ProductId;
  name: string;
  packCount: number;
  subtitle: string;
  isVirtualOnly?: boolean;
}

export interface OpenedCard {
  card: PokemonCard;
  finish: CardFinish;
  slotLabel: string;
}

export interface OpenedPack {
  id: string;
  packNumber: number;
  cards: OpenedCard[];
  productId: ProductId;
  openedAt: string;
}

export interface ProductSession {
  id: string;
  productId: ProductId;
  packCount: number;
  openedPacks: OpenedPack[];
  remainingPacks: number;
  createdAt: string;
}

export interface CollectionEntry {
  key: string;
  cardId: string;
  finish: CardFinish;
  count: number;
  firstOpenedAt: string;
  lastOpenedAt: string;
}

export interface CollectionState {
  entries: Record<string, CollectionEntry>;
  history: OpenedPack[];
}
