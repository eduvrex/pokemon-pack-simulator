import type { ProductDefinition } from "../types";

export const products: ProductDefinition[] = [
  {
    id: "single-pack",
    name: "Single Pack",
    packCount: 1,
    subtitle: "Virtual only. Useful for quick testing and single-hit chasing.",
    isVirtualOnly: true
  },
  {
    id: "mini-tin",
    name: "Mini Tin",
    packCount: 2,
    subtitle: "Two Ascended Heroes packs."
  },
  {
    id: "tech-sticker",
    name: "Tech Sticker Collection",
    packCount: 3,
    subtitle: "Three packs plus stickers and promo."
  },
  {
    id: "ex-box",
    name: "ex Box",
    packCount: 4,
    subtitle: "Four packs plus regular and jumbo promo."
  },
  {
    id: "deluxe-pin",
    name: "Deluxe Pin Collection",
    packCount: 5,
    subtitle: "Five packs plus promos and a pin."
  },
  {
    id: "booster-bundle",
    name: "Booster Bundle",
    packCount: 6,
    subtitle: "Six-pack burst opening."
  },
  {
    id: "elite-trainer-box",
    name: "Elite Trainer Box",
    packCount: 9,
    subtitle: "Nine packs plus the full table kit."
  },
  {
    id: "poster-collection",
    name: "Premium Poster Collection",
    packCount: 10,
    subtitle: "Ten packs, poster, promo."
  },
  {
    id: "pokemon-center-etb",
    name: "Pokemon Center ETB",
    packCount: 11,
    subtitle: "Eleven packs and the stamped promo."
  }
];
