import { useState } from "react";
import type { PokemonCard } from "../types";

interface CardImageProps {
  card: PokemonCard;
  // "label" shows the card name and rarity; "blank" shows an empty card-shaped tile.
  fallback?: "label" | "blank";
}

export function CardImage({ card, fallback = "blank" }: CardImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = card.imagePath;

  if (src && src !== failedSrc) {
    // Name, rarity and collector number, so the image says which card it is on its own.
    const alt = `${card.name}, ${card.rarity}, ${card.setCode} ${card.number}`;
    // Not draggable: a native image drag cancels the pointer events the reveal swipe relies on.
    return <img src={src} alt={alt} loading="lazy" draggable={false} onError={() => setFailedSrc(src)} />;
  }

  if (fallback === "label") {
    return (
      <div className="card-fallback">
        <h3>{card.name}</h3>
        <p>{card.rarity}</p>
      </div>
    );
  }

  return <div className="placeholder" />;
}
