import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent
} from "react";
import { CardImage } from "./components/CardImage";
import { ascendedHeroesSeed } from "./data/ascendedHeroesSeed";
import { products } from "./data/products";
import { generatePack, normalizeDataset } from "./lib/packSimulator";
import {
  clearCollectionState,
  loadCollectionState,
  recordOpenedPack,
  saveCollectionState
} from "./lib/storage";
import type {
  CardDataset,
  CollectionState,
  OpenedCard,
  OpenedPack,
  ProductDefinition,
  ProductSession,
  PokemonCard
} from "./types";

type Stage = "sealed" | "pack-ready" | "revealing" | "complete" | "product-summary";
type RevealTier = "base" | "foil" | "rare" | "chase";

const rarityRank = new Map([
  ["Mega Hyper Rare", 8],
  ["Special Illustration Rare", 7],
  ["Mega Attack Rare", 6],
  ["Ultra Rare", 5],
  ["Illustration Rare", 4],
  ["Double Rare", 3],
  ["Rare", 2],
  ["Uncommon", 1],
  ["Common", 0]
]);

const finishRank = new Map([
  ["textured-holo", 5],
  ["holo", 4],
  ["holo-rare", 3],
  ["dusk-ball-reverse-holo", 2],
  ["quick-ball-reverse-holo", 2],
  ["friend-ball-reverse-holo", 2],
  ["love-ball-reverse-holo", 2],
  ["poke-ball-reverse-holo", 2],
  ["team-rocket-r-reverse-holo", 2],
  ["energy-reverse-holo", 1],
  ["plain-reverse-holo", 1],
  ["normal", 0]
]);

function buildSession(product: ProductDefinition): ProductSession {
  return {
    id: `session-${Date.now()}`,
    productId: product.id,
    packCount: product.packCount,
    remainingPacks: product.packCount,
    openedPacks: [],
    createdAt: new Date().toISOString()
  };
}

function formatFinish(value: string) {
  return value
    .split("-")
    .map((part) => (part === "r" ? "R" : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");
}

/** Lets a focusable card react to Enter or Space the way a button does. */
function activateOnKey(activate: () => void) {
  return (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate();
    }
  };
}

function openedCardScore(opened: OpenedCard) {
  return (rarityRank.get(opened.card.rarity) ?? 0) * 10 + (finishRank.get(opened.finish) ?? 0);
}

function compareOpenedCards(left: OpenedCard, right: OpenedCard) {
  return openedCardScore(right) - openedCardScore(left);
}

function getRevealTier(opened: OpenedCard | null): RevealTier {
  if (!opened) {
    return "base";
  }

  if (
    ["Ultra Rare", "Mega Attack Rare", "Special Illustration Rare", "Mega Hyper Rare"].includes(
      opened.card.rarity
    )
  ) {
    return "chase";
  }

  if (
    ["Rare", "Double Rare", "Illustration Rare"].includes(opened.card.rarity) ||
    ["holo-rare", "holo", "textured-holo"].includes(opened.finish)
  ) {
    return "rare";
  }

  if (opened.finish !== "normal") {
    return "foil";
  }

  return "base";
}

function summarizePack(pack: OpenedPack) {
  const sorted = [...pack.cards].sort(compareOpenedCards);
  const bestHit = sorted[0];
  const foilCards = pack.cards.filter((card) => card.finish !== "normal");
  const pokemonCount = pack.cards.filter((card) => card.card.supertype === "Pokemon").length;
  const trainerCount = pack.cards.filter((card) => card.card.supertype === "Trainer").length;
  const energyCount = pack.cards.filter((card) => card.card.supertype === "Energy").length;

  return {
    bestHit,
    foilCards,
    pokemonCount,
    trainerCount,
    energyCount
  };
}

function hitTone(opened: OpenedCard) {
  const tier = getRevealTier(opened);
  if (tier === "chase") {
    return "chase";
  }
  if (tier === "rare") {
    return "rare";
  }
  if (tier === "foil") {
    return "foil";
  }
  return "base";
}

export default function App() {
  const [dataset, setDataset] = useState<CardDataset>(normalizeDataset(ascendedHeroesSeed));
  const [selectedProduct, setSelectedProduct] = useState<ProductDefinition>(
    products.find((product) => product.id === "elite-trainer-box") ?? products[0]!
  );
  const [collection, setCollection] = useState<CollectionState>(() => loadCollectionState());
  const [session, setSession] = useState<ProductSession | null>(null);
  const [currentPack, setCurrentPack] = useState<OpenedPack | null>(null);
  const [revealedIndex, setRevealedIndex] = useState(0);
  const [stage, setStage] = useState<Stage>("sealed");
  const [dragStart, setDragStart] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [inventoryQuery, setInventoryQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState<string>("all");
  const [toast, setToast] = useState<string | null>(null);
  const [viewingCard, setViewingCard] = useState<PokemonCard | null>(null);
  const autoRipRef = useRef(false);
  const sessionStartKeysRef = useRef<Set<string>>(new Set());
  // Set when a swipe revealed a card, so the click that follows the release is ignored.
  const swipeAdvancedRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/data/ascended-heroes/cards.json", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: CardDataset | null) => {
        if (payload?.cards?.length) {
          setDataset(normalizeDataset(payload));
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  useEffect(() => {
    saveCollectionState(collection);
  }, [collection]);

  // Warm the browser cache so remote card images are ready before each reveal.
  useEffect(() => {
    currentPack?.cards.forEach(({ card }) => {
      if (card.imagePath) new Image().src = card.imagePath;
    });
  }, [currentPack]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);

  const totalCardsOpened = useMemo(
    () =>
      Object.values(collection.entries).reduce((sum, entry) => sum + entry.count, 0),
    [collection.entries]
  );

  const distinctCards = useMemo(() => {
    const unique = new Set(Object.values(collection.entries).map((entry) => entry.cardId));
    return unique.size;
  }, [collection.entries]);

  const currentCard = currentPack?.cards[revealedIndex] ?? null;
  const currentRevealTier = getRevealTier(currentCard);
  const revealKey = currentPack ? `${currentPack.id}-${revealedIndex}` : "idle";

  const setProgress = useMemo(() => {
    const ownedCardIds = new Set(
      Object.values(collection.entries).map((entry) => entry.cardId)
    );
    const total = dataset.cards.length;
    const owned = dataset.cards.filter((card) => ownedCardIds.has(card.id)).length;
    return { owned, total, pct: total ? Math.round((owned / total) * 100) : 0 };
  }, [collection.entries, dataset.cards]);

  const availableRarities = useMemo(() => {
    const set = new Set<string>();
    Object.values(collection.entries).forEach((entry) => {
      const card = dataset.cards.find((item) => item.id === entry.cardId);
      if (card) set.add(card.rarity);
    });
    return Array.from(set).sort(
      (a, b) => (rarityRank.get(b) ?? 0) - (rarityRank.get(a) ?? 0)
    );
  }, [collection.entries, dataset.cards]);

  const inventoryRows = useMemo(() => {
    const query = inventoryQuery.trim().toLowerCase();
    return Object.values(collection.entries)
      .map((entry) => {
        const card = dataset.cards.find((item) => item.id === entry.cardId);
        return card ? { entry, card } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .filter(({ card }) => {
        if (rarityFilter !== "all" && card.rarity !== rarityFilter) return false;
        if (!query) return true;
        return (
          card.name.toLowerCase().includes(query) ||
          card.rarity.toLowerCase().includes(query) ||
          (card.setCode?.toLowerCase().includes(query) ?? false)
        );
      })
      .sort((left, right) => {
        if (left.card.rarity !== right.card.rarity) {
          return (
            (rarityRank.get(right.card.rarity) ?? 0) -
            (rarityRank.get(left.card.rarity) ?? 0)
          );
        }

        if (left.entry.finish !== right.entry.finish) {
          return (
            (finishRank.get(right.entry.finish) ?? 0) -
            (finishRank.get(left.entry.finish) ?? 0)
          );
        }

        return left.card.name.localeCompare(right.card.name);
      });
  }, [collection.entries, dataset.cards, inventoryQuery, rarityFilter]);

  const currentPackSummary = currentPack ? summarizePack(currentPack) : null;

  const productSummary = useMemo(() => {
    if (!session || session.openedPacks.length === 0) return null;
    const allCards = session.openedPacks.flatMap((pack) => pack.cards);
    const sorted = [...allCards].sort(compareOpenedCards);
    const startKeys = sessionStartKeysRef.current;
    const newUniqueIds = new Set<string>();
    for (const opened of allCards) {
      if (!startKeys.has(opened.card.id)) newUniqueIds.add(opened.card.id);
    }
    const rarityCounts = new Map<string, number>();
    for (const opened of allCards) {
      const r = opened.card.rarity;
      rarityCounts.set(r, (rarityCounts.get(r) ?? 0) + 1);
    }
    const tierTallies = { chase: 0, rare: 0, foil: 0 };
    for (const opened of allCards) {
      const t = getRevealTier(opened);
      if (t === "chase") tierTallies.chase += 1;
      else if (t === "rare") tierTallies.rare += 1;
      else if (t === "foil") tierTallies.foil += 1;
    }
    return {
      totalCards: allCards.length,
      totalPacks: session.openedPacks.length,
      bestHits: sorted.slice(0, 6),
      newUniqueCount: newUniqueIds.size,
      rarityCounts: Array.from(rarityCounts.entries()).sort(
        (a, b) => (rarityRank.get(b[0]) ?? 0) - (rarityRank.get(a[0]) ?? 0)
      ),
      tierTallies
    };
  }, [session]);

  const revealNext = useCallback(() => {
    if (!currentPack) {
      return;
    }

    if (revealedIndex < currentPack.cards.length - 1) {
      setRevealedIndex((current) => current + 1);
      return;
    }

    setCollection((existing) => recordOpenedPack(existing, currentPack));
    setSession((existing) => {
      if (!existing) {
        return existing;
      }

      const nextOpened = [...existing.openedPacks, currentPack];
      return {
        ...existing,
        openedPacks: nextOpened,
        remainingPacks: Math.max(existing.remainingPacks - 1, 0)
      };
    });

    setStage("complete");
  }, [currentPack, revealedIndex]);

  const revealAll = useCallback(() => {
    if (!currentPack) return;
    setRevealedIndex(currentPack.cards.length - 1);
    setCollection((existing) => recordOpenedPack(existing, currentPack));
    setSession((existing) => {
      if (!existing) return existing;
      return {
        ...existing,
        openedPacks: [...existing.openedPacks, currentPack],
        remainingPacks: Math.max(existing.remainingPacks - 1, 0)
      };
    });
    setStage("complete");
  }, [currentPack]);

  const resetCollection = () => {
    if (window.confirm("Reset entire collection and history? This cannot be undone.")) {
      setCollection(clearCollectionState());
      setToast("Collection cleared");
    }
  };

  const startProduct = () => {
    sessionStartKeysRef.current = new Set(
      Object.values(collection.entries).map((entry) => entry.cardId)
    );
    setSession(buildSession(selectedProduct));
    setCurrentPack(null);
    setRevealedIndex(0);
    setStage("pack-ready");
  };

  const openNextPack = useCallback(() => {
    const activeSession = session ?? buildSession(selectedProduct);
    const packNumber = activeSession.openedPacks.length + 1;
    const openedPack = generatePack(dataset, packNumber, activeSession.productId);

    setSession(activeSession);
    setCurrentPack(openedPack);
    setRevealedIndex(0);
    setStage("revealing");
  }, [dataset, selectedProduct, session]);

  const autoRipProduct = () => {
    autoRipRef.current = true;
    if (!session) {
      sessionStartKeysRef.current = new Set(
        Object.values(collection.entries).map((entry) => entry.cardId)
      );
    }
    let working = session ?? buildSession(selectedProduct);
    let nextCollection = collection;
    const newPacks: OpenedPack[] = [];
    while (working.remainingPacks > 0) {
      const packNumber = working.openedPacks.length + newPacks.length + 1;
      const opened = generatePack(dataset, packNumber, working.productId);
      newPacks.push(opened);
      nextCollection = recordOpenedPack(nextCollection, opened);
      working = {
        ...working,
        remainingPacks: working.remainingPacks - 1
      };
    }
    const finalSession: ProductSession = {
      ...working,
      openedPacks: [...working.openedPacks, ...newPacks]
    };
    setSession(finalSession);
    setCollection(nextCollection);
    setCurrentPack(newPacks[newPacks.length - 1] ?? null);
    setRevealedIndex(newPacks[newPacks.length - 1]?.cards.length ? newPacks[newPacks.length - 1]!.cards.length - 1 : 0);
    setStage("product-summary");
    setToast(`Auto-ripped ${newPacks.length} packs`);
    autoRipRef.current = false;
  };

  const finishProduct = () => {
    setStage("sealed");
    setCurrentPack(null);
    setSession(null);
    setRevealedIndex(0);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (event.key === "Escape" && viewingCard) {
        event.preventDefault();
        setViewingCard(null);
        return;
      }
      // The card lightbox is modal, so pack shortcuts wait until it closes.
      if (viewingCard) {
        return;
      }
      // Enter and Space on a focused button or card belong to that control.
      const onControl = target?.closest('button, a[href], [role="button"]') != null;
      if ((event.key === " " || event.key === "Enter") && onControl) {
        return;
      }
      if (event.key === " " || event.key === "Enter" || event.key === "ArrowRight") {
        if (stage === "revealing") {
          event.preventDefault();
          revealNext();
        } else if (stage === "pack-ready") {
          event.preventDefault();
          openNextPack();
        } else if (stage === "complete" && session && session.remainingPacks > 0) {
          event.preventDefault();
          openNextPack();
        }
      } else if (event.key === "Escape" && stage === "revealing") {
        event.preventDefault();
        revealAll();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [stage, session, revealNext, revealAll, openNextPack, viewingCard]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    setDragStart(event.clientX);
    setDragOffset(0);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStart === null) {
      return;
    }

    setDragOffset(event.clientX - dragStart);
  };

  const handlePointerUp = () => {
    if (Math.abs(dragOffset) > 90) {
      swipeAdvancedRef.current = true;
      revealNext();
    }
    setDragStart(null);
    setDragOffset(0);
  };

  // A click on the reveal (not on its buttons) advances the card, unless the click
  // is just the tail of a swipe that already advanced it.
  const handleRevealClick = () => {
    if (swipeAdvancedRef.current) {
      swipeAdvancedRef.current = false;
      return;
    }
    revealNext();
  };

  // Announced by the live region in the stage: the digest of a finished pack, or the product summary.
  const liveMessage =
    stage === "complete" && currentPack && currentPackSummary
      ? `Pack ${currentPack.packNumber} opened. Best hit: ${currentPackSummary.bestHit.card.name}, ${currentPackSummary.bestHit.card.rarity}, ${formatFinish(currentPackSummary.bestHit.finish)}.`
      : stage === "product-summary" && productSummary
        ? `${selectedProduct.name} complete: ${productSummary.totalPacks} packs, ${productSummary.totalCards} cards, ${productSummary.newUniqueCount} new unique.`
        : "";

  const sortedCurrentPack = currentPack
    ? [...currentPack.cards].sort(compareOpenedCards)
    : [];

  return (
    <div className="pkmn-app">
      <header className="topbar">
        <div className="brand">
          <div className="pokeball" aria-hidden="true">
            <div className="pokeball-button" />
          </div>
          <div className="brand-text">
            <p className="brand-eyebrow">Ascended Heroes</p>
            <h1>Pack Simulator</h1>
          </div>
        </div>
        <div className="topbar-stats">
          <div className="chip">
            <span>Opened</span>
            <strong>{totalCardsOpened}</strong>
          </div>
          <div className="chip">
            <span>Unique</span>
            <strong>{distinctCards}</strong>
          </div>
          <div className="chip accent">
            <span>Set</span>
            <strong>{setProgress.pct}%</strong>
          </div>
        </div>
      </header>

      <div className="stage-grid">
        <aside className="products-rail">
          <p className="rail-eyebrow">Choose your rip</p>
          <div className="product-cards">
            {products.map((product) => (
              <button
                key={product.id}
                type="button"
                className={`product-card ${selectedProduct.id === product.id ? "active" : ""}`}
                aria-pressed={selectedProduct.id === product.id}
                onClick={() => setSelectedProduct(product)}
              >
                <div className="product-icon">{product.packCount}</div>
                <div className="product-meta">
                  <strong>{product.name}</strong>
                  <span>{product.subtitle}</span>
                </div>
              </button>
            ))}
          </div>

          {session ? (
            <div className="session-card">
              <p className="rail-eyebrow">Session</p>
              <div className="session-row">
                <span>Opened</span>
                <strong>{session.openedPacks.length}</strong>
              </div>
              <div className="session-row">
                <span>Remaining</span>
                <strong>{session.remainingPacks}</strong>
              </div>
              <button className="link-btn" onClick={finishProduct} type="button">
                End session
              </button>
            </div>
          ) : null}
        </aside>

        <section className="stage">
          <p className="sr-only" role="status" aria-live="polite">
            {liveMessage}
          </p>
          {stage === "sealed" ? (
            <div className="stage-inner">
              <div className="floating-pack">
                <div className="pack-body">
                  <div className="pack-stripe" />
                  <div className="pack-logo">Ascended<br />Heroes</div>
                  <div className="pack-foot">{selectedProduct.packCount} packs</div>
                </div>
                <div className="floor-shadow" />
              </div>
              <h2 className="stage-title">{selectedProduct.name}</h2>
              <p className="stage-sub">{selectedProduct.subtitle}</p>
              <div className="cta-row">
                <button className="btn btn-primary" onClick={startProduct} type="button">
                  Begin opening
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setSession(buildSession(selectedProduct));
                    setStage("pack-ready");
                    window.setTimeout(autoRipProduct, 0);
                  }}
                  type="button"
                >
                  Auto-rip
                </button>
              </div>
              <p className="kbd-hint">
                <kbd>Space</kbd> reveal · <kbd>Esc</kbd> flip all
              </p>
            </div>
          ) : null}

          {stage === "pack-ready" && session ? (
            <div className="stage-inner">
              <button className="floating-pack ready" onClick={openNextPack} type="button" aria-label="Open pack">
                <div className="pack-body">
                  <div className="pack-stripe" />
                  <div className="pack-logo">Pack<br />{session.openedPacks.length + 1}</div>
                  <div className="pack-foot">{session.remainingPacks} sealed</div>
                </div>
                <div className="floor-shadow" />
              </button>
              <h2 className="stage-title">Tap to rip</h2>
              <div className="cta-row">
                <button className="btn btn-primary" onClick={openNextPack} type="button">
                  Open pack
                </button>
                <button className="btn btn-ghost" onClick={autoRipProduct} type="button">
                  Auto-rip remaining
                </button>
              </div>
            </div>
          ) : null}

          {stage === "complete" && currentPack && session && currentPackSummary ? (
            <div className="stage-inner complete">
              <p className="rail-eyebrow">Pack {currentPack.packNumber} digest</p>
              <div className={`hero-hit tone-${hitTone(currentPackSummary.bestHit)}`}>
                <CardImage card={currentPackSummary.bestHit.card} />
                <div>
                  <span className="rail-eyebrow">Best hit</span>
                  <h3>{currentPackSummary.bestHit.card.name}</h3>
                  <p>
                    {currentPackSummary.bestHit.card.rarity} ·{" "}
                    {formatFinish(currentPackSummary.bestHit.finish)}
                  </p>
                </div>
              </div>

              <div className="pull-grid">
                {sortedCurrentPack.map((opened) => (
                  <article
                    key={`${opened.card.id}-${opened.slotLabel}-${opened.finish}`}
                    className={`pull-tile tone-${hitTone(opened)}`}
                    onClick={() => setViewingCard(opened.card)}
                    onKeyDown={activateOnKey(() => setViewingCard(opened.card))}
                    role="button"
                    tabIndex={0}
                  >
                    <CardImage card={opened.card} />
                    <span className="pull-name">{opened.card.name}</span>
                  </article>
                ))}
              </div>

              <div className="cta-row">
                {session.remainingPacks > 0 ? (
                  <button className="btn btn-primary" onClick={openNextPack} type="button">
                    Next pack ({session.remainingPacks} left)
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => setStage("product-summary")} type="button">
                    View product summary
                  </button>
                )}
                <button className="btn btn-ghost" onClick={finishProduct} type="button">
                  End session
                </button>
              </div>
            </div>
          ) : null}

          {stage === "product-summary" && session && productSummary ? (
            <div className="stage-inner product-summary">
              <div className="ps-banner">
                <p className="rail-eyebrow">Product complete</p>
                <h2 className="stage-title">{selectedProduct.name}</h2>
                <p className="stage-sub">
                  {productSummary.totalPacks} packs · {productSummary.totalCards} cards · {productSummary.newUniqueCount} new uniques
                </p>
              </div>

              <div className="ps-tier-row">
                <div className="ps-tier tone-chase">
                  <span>Chase</span>
                  <strong>{productSummary.tierTallies.chase}</strong>
                </div>
                <div className="ps-tier tone-rare">
                  <span>Rare hits</span>
                  <strong>{productSummary.tierTallies.rare}</strong>
                </div>
                <div className="ps-tier tone-foil">
                  <span>Foils</span>
                  <strong>{productSummary.tierTallies.foil}</strong>
                </div>
              </div>

              <div className="ps-best">
                <p className="rail-eyebrow">Top hits</p>
                <div className="ps-best-grid">
                  {productSummary.bestHits.map((opened, idx) => (
                    <article
                      key={`${opened.card.id}-${idx}-${opened.finish}`}
                      className={`ps-best-card tone-${hitTone(opened)}`}
                      onClick={() => setViewingCard(opened.card)}
                      onKeyDown={activateOnKey(() => setViewingCard(opened.card))}
                      role="button"
                      tabIndex={0}
                    >
                      <CardImage card={opened.card} />
                      <div className="ps-best-meta">
                        <strong>{opened.card.name}</strong>
                        <span>{opened.card.rarity}</span>
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              <div className="ps-rarity">
                <p className="rail-eyebrow">Rarity breakdown</p>
                <div className="ps-rarity-list">
                  {productSummary.rarityCounts.map(([rarity, count]) => (
                    <div key={rarity} className="ps-rarity-row">
                      <span>{rarity}</span>
                      <strong>×{count}</strong>
                    </div>
                  ))}
                </div>
              </div>

              <div className="cta-row">
                <button className="btn btn-primary" onClick={finishProduct} type="button">
                  New session
                </button>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <section className="vault">
        <header className="vault-head">
          <div>
            <p className="rail-eyebrow">Vault</p>
            <h2>Your collection</h2>
          </div>
          <div className="set-progress">
            <div className="set-progress-head">
              <span>Set completion</span>
              <strong>{setProgress.pct}%</strong>
            </div>
            <div className="set-progress-bar">
              <div className="set-progress-fill" style={{ width: `${setProgress.pct}%` }} />
            </div>
            <small>
              {setProgress.owned} / {setProgress.total} unique
            </small>
          </div>
        </header>

        <div className="vault-controls">
          <input
            type="search"
            className="search"
            aria-label="Search your collection"
            placeholder="Search by name or rarity…"
            value={inventoryQuery}
            onChange={(e) => setInventoryQuery(e.target.value)}
          />
          <select
            className="search"
            aria-label="Filter by rarity"
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value)}
          >
            <option value="all">All rarities</option>
            {availableRarities.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {Object.keys(collection.entries).length > 0 ? (
            <button className="btn btn-ghost danger" onClick={resetCollection} type="button">
              Reset
            </button>
          ) : null}
        </div>

        <div className="vault-grid">
          {inventoryRows.length === 0 ? (
            <div className="empty">
              {Object.keys(collection.entries).length === 0
                ? "Open a pack to start your collection."
                : "No cards match your filters."}
            </div>
          ) : (
            inventoryRows.map(({ entry, card }) => (
              <article
                key={entry.key}
                className={`vault-card finish-${entry.finish}`}
                title={`${card.name} · ${card.rarity} · ${formatFinish(entry.finish)}`}
                onClick={() => setViewingCard(card)}
                onKeyDown={activateOnKey(() => setViewingCard(card))}
                role="button"
                tabIndex={0}
              >
                <CardImage card={card} />
                <span className="count-badge">×{entry.count}</span>
                <div className="vault-card-meta">
                  <strong>{card.name}</strong>
                  <span>{card.rarity}</span>
                </div>
              </article>
            ))
          )}
        </div>
      </section>

      {stage === "revealing" && currentPack && currentCard ? (
        <div
          className={`reveal-overlay tier-${currentRevealTier}`}
          onClick={handleRevealClick}
          onPointerDown={() => {
            swipeAdvancedRef.current = false;
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Pack reveal"
        >
          <div className="overlay-top">
            <div className="overlay-meta">
              <span>Pack {currentPack.packNumber}</span>
              <span>
                {revealedIndex + 1} / {currentPack.cards.length}
              </span>
            </div>
            <div className="overlay-progress">
              {currentPack.cards.map((_, idx) => (
                <span key={idx} className={`pip ${idx <= revealedIndex ? "on" : ""}`} />
              ))}
            </div>
          </div>

          <div
            className="overlay-card-shell"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onClick={(e) => {
              e.stopPropagation();
              handleRevealClick();
            }}
          >
            {(() => {
              const fromEnd = currentPack.cards.length - 1 - revealedIndex;
              const slotClass =
                fromEnd === 0 ? "slot-final" : fromEnd === 1 ? "slot-second" : fromEnd === 2 ? "slot-third" : "slot-base";
              const showHolo = fromEnd <= 2;
              return (
                <div
                  key={revealKey}
                  className={`reveal-card tier-${currentRevealTier} finish-${currentCard.finish} ${slotClass} ${showHolo ? "show-holo" : ""}`}
                  style={{
                    transform: `rotate(${dragOffset / 32}deg) translateX(${dragOffset}px)`
                  }}
                >
                  <CardImage card={currentCard.card} fallback="label" />
                  <div className="holo-sheen" />
                  <div className="card-shimmer" />
                  <div className="card-burst" />
                  {slotClass === "slot-final" && currentRevealTier === "chase" ? (
                    <>
                      <div className="chase-rays" />
                      <div className="chase-sparkles">
                        {Array.from({ length: 12 }).map((_, i) => (
                          <span key={i} style={{ ["--i" as never]: i }} />
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              );
            })()}
          </div>

          <div className="overlay-bottom">
            <div className="overlay-info">
              <strong>{currentCard.card.name}</strong>
              <p>
                {currentCard.card.rarity} · {formatFinish(currentCard.finish)}
              </p>
            </div>
            <div className="overlay-actions">
              <button
                className={`btn btn-primary tier-${currentRevealTier}`}
                autoFocus
                onClick={(e) => {
                  e.stopPropagation();
                  revealNext();
                }}
                type="button"
              >
                {revealedIndex === currentPack.cards.length - 1 ? "Finish pack" : "Next card"}
              </button>
              <button
                className="btn btn-ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  revealAll();
                }}
                type="button"
              >
                Reveal all
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {viewingCard ? (
        <div
          className="card-lightbox"
          onClick={() => setViewingCard(null)}
          role="dialog"
          aria-modal="true"
          aria-label={viewingCard.name}
        >
          <button
            className="lightbox-close"
            onClick={(e) => {
              e.stopPropagation();
              setViewingCard(null);
            }}
            type="button"
            aria-label="Close"
            autoFocus
          >
            ×
          </button>
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <CardImage card={viewingCard} fallback="label" />
          </div>
          <div className="lightbox-info">
            <strong>{viewingCard.name}</strong>
            <p>
              {viewingCard.rarity} · {viewingCard.setCode} #{viewingCard.number}
            </p>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
