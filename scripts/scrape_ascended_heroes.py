#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, asdict
from html import unescape
from pathlib import Path
from typing import Iterable
from urllib.parse import urljoin
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup


SET_URL = "https://pkmncards.com/set/ascended-heroes/"
USER_AGENT = "pokemon-pack-simulator-card-fetcher/0.2 (non-commercial fan project)"
DEFAULT_DELAY = 1.0
TYPE_SYMBOLS = {
    "G": "Grass",
    "R": "Fire",
    "W": "Water",
    "L": "Lightning",
    "P": "Psychic",
    "F": "Fighting",
    "D": "Darkness",
    "M": "Metal",
    "N": "Dragon",
    "Y": "Fairy",
    "C": "Colorless",
}
TRAINER_SUBTYPES = [
    "Supporter",
    "Item",
    "Stadium",
    "Pokémon Tool",
    "Technical Machine",
    "Tool"
]
ENERGY_SUBTYPES = ["Basic", "Special"]


RARITY_ORDER = {
    "Common",
    "Uncommon",
    "Rare",
    "Double Rare",
    "Illustration Rare",
    "Ultra Rare",
    "Mega Attack Rare",
    "Special Illustration Rare",
    "Mega Hyper Rare",
}


@dataclass
class CardRecord:
    id: str
    name: str
    setCode: str
    setName: str
    number: str
    rarity: str
    supertype: str
    subtypes: list[str]
    pokemonTypes: list[str]
    hp: int | None = None
    stage: str | None = None
    evolvesFrom: str | None = None
    illustrator: str | None = None
    regulationMark: str | None = None
    imageUrl: str | None = None
    localImagePath: str | None = None
    sourceUrl: str | None = None


class RateLimiter:
    """Spaces requests out globally so worker threads never exceed one request per `delay` seconds."""

    def __init__(self, delay: float) -> None:
        self.delay = delay
        self._lock = threading.Lock()
        self._last_request = 0.0

    def wait(self) -> None:
        with self._lock:
            remaining = self._last_request + self.delay - time.monotonic()
            if remaining > 0:
                time.sleep(remaining)
            self._last_request = time.monotonic()


RATE_LIMITER = RateLimiter(DEFAULT_DELAY)


def fetch(url: str) -> str:
    RATE_LIMITER.wait()
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="replace")


def fetch_bytes(url: str) -> bytes:
    RATE_LIMITER.wait()
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=30) as response:
        return response.read()


def strip_tags(html: str) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", "", html)
    text = re.sub(r"<style[\s\S]*?</style>", "", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text)
    return unescape(text).strip()


def normalize_line(value: str) -> str:
    return re.sub(r"\s+", " ", unescape(value)).strip()


def soup_lines(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    return [normalize_line(line) for line in soup.get_text("\n").splitlines() if normalize_line(line)]


def soup_tokens(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    return [normalize_line(token) for token in soup.stripped_strings if normalize_line(token)]


def parse_card_links(set_html: str) -> list[str]:
    soup = BeautifulSoup(set_html, "html.parser")
    links = {
        urljoin(SET_URL, anchor.get("href", ""))
        for anchor in soup.select('a[href*="/card/"]')
        if anchor.get("href")
    }
    return sorted(link for link in links if "/card/" in link)


def search(pattern: str, text: str) -> str | None:
    match = re.search(pattern, text, flags=re.IGNORECASE)
    return match.group(1).strip() if match else None


def normalize_rarity(value: str | None) -> str:
    if not value:
        return "Rare"
    cleaned = value.strip()
    return cleaned if cleaned in RARITY_ORDER else cleaned.title()


def find_line(lines: list[str], pattern: str) -> str | None:
    for line in lines:
        if re.search(pattern, line, flags=re.IGNORECASE):
            return line
    return None


def parse_types(header_line: str | None) -> list[str]:
    if not header_line:
        return []
    symbols = re.findall(r"\{\s*([A-Z])\s*\}", header_line)
    return [TYPE_SYMBOLS.get(symbol, symbol) for symbol in symbols]


def parse_supertype_and_subtypes(type_line: str | None) -> tuple[str, list[str], str | None, str | None]:
    if not type_line:
        return "Pokemon", [], None, None

    if type_line.startswith("Trainer ›") or type_line.startswith("Energy ›"):
        left, right = [part.strip() for part in type_line.split("›", 1)]
        subtype = right.split("·", 1)[0].strip()
        return left, [subtype], None, None

    if "›" not in type_line:
        return "Pokemon", [], None, None

    _, right = [part.strip() for part in type_line.split("›", 1)]
    stage = right.split(":", 1)[0].strip()
    evolves_from = None
    evolves_match = re.search(r"Evolves from ([A-Za-z0-9'’.\- ]+)", type_line)
    if evolves_match:
        evolves_from = evolves_match.group(1).strip()
    return "Pokemon", [stage], stage, evolves_from


def parse_image_url(card_url: str, soup: BeautifulSoup) -> str | None:
    for anchor in soup.find_all("a", href=True):
        label = normalize_line(anchor.get_text(" ", strip=True))
        href = urljoin(card_url, anchor["href"])
        if label.startswith("png") and href.lower().endswith(".png"):
            return href
    return None


def parse_card_page(url: str, images_dir: Path, download_images: bool) -> CardRecord:
    html = fetch(url)
    soup = BeautifulSoup(html, "html.parser")
    tokens = soup_tokens(html)
    heading = soup.find("h1")
    if not heading:
        raise ValueError(f"Could not find card title for {url}")

    title_line = normalize_line(heading.get_text(" ", strip=True))
    name = title_line.split("·", 1)[0].strip()
    number = search(r"-asc-(\d{3})/?$", url) or "000"
    title_index = max(index for index, token in enumerate(tokens) if token == title_line)
    end_index = next(
        (index for index in range(title_index + 1, len(tokens)) if tokens[index] == "Reader Interactions"),
        len(tokens),
    )
    card_tokens = tokens[title_index:end_index]
    card_text = " ".join(card_tokens)
    rarity = normalize_rarity(
        search(rf"#\s*{number}\s*/\s*\d+\s*:\s*([A-Za-z ]+)\s*·", card_text)
    )
    hp = search(rf"{re.escape(name)}\s*·\s*(\d+)\s*HP", card_text)
    type_symbols = search(
        rf"{re.escape(name)}\s*·\s*\d+\s*HP\s*·\s*((?:\{{\s*[A-Z]\s*\}}\s*)+)",
        card_text,
    )
    set_code = search(r"Ascended Heroes \(([^,)]+)", title_line) or "ASC"
    regulation_mark = search(r"Mark:\s*([A-Z])", card_text)
    illustrator = search(r"illus\.\s*([A-Za-z0-9'’.\- ]+?)\s*Mega Evolution", card_text)

    trainer_supertype = search(r"\b(Trainer|Energy)\s*›", card_text)
    if trainer_supertype:
        supertype = trainer_supertype
        allowed = TRAINER_SUBTYPES if supertype == "Trainer" else ENERGY_SUBTYPES
        subtype = search(
            rf"{supertype}\s*›\s*({'|'.join(re.escape(item) for item in allowed)})",
            card_text,
        )
        subtypes = [subtype] if subtype else []
        stage = None
        evolves_from = None
    else:
        supertype = "Pokemon"
        stage = search(
            r"Pokémon(?:\s+[A-Za-z0-9 ]+)?\s*\(\s*[^)]+\s*\)\s*›\s*([A-Za-z0-9 ]+)",
            card_text,
        )
        evolves_from = search(r"Evolves from\s*([A-Za-z0-9'’.\- ]+)", card_text)
        subtypes = [stage] if stage else []
        if name.endswith(" ex") or re.search(r"\bis:\s*ex\b", card_text):
            subtypes.append("ex")

    image_url = parse_image_url(url, soup)
    local_image_path = None

    if image_url and download_images:
        safe_name = re.sub(r"[^A-Za-z0-9]+", "-", f"{number}-{name.lower()}").strip("-")
        image_bytes = fetch_bytes(image_url)
        filename = f"{safe_name}.png"
        image_path = images_dir / filename
        image_path.write_bytes(image_bytes)
        local_image_path = f"/data/ascended-heroes/images/{filename}"

    return CardRecord(
        id=f"asc-{number}",
        name=name,
        setCode=set_code,
        setName="Ascended Heroes",
        number=number,
        rarity=rarity,
        supertype=supertype,
        subtypes=subtypes,
        pokemonTypes=parse_types(type_symbols),
        hp=int(hp) if hp else None,
        stage=stage,
        evolvesFrom=evolves_from,
        illustrator=illustrator,
        regulationMark=regulation_mark,
        imageUrl=image_url,
        localImagePath=local_image_path,
        sourceUrl=url,
    )


def debug_card_page(url: str) -> None:
    html = fetch(url)
    for line in soup_lines(html):
        print(line)


def scrape(
    output_dir: Path,
    delay: float,
    limit: int | None,
    workers: int,
    download_images: bool,
) -> dict:
    RATE_LIMITER.delay = delay
    set_html = fetch(SET_URL)
    links = parse_card_links(set_html)
    if not links:
        raise RuntimeError("No card links found on the set page.")

    if limit is not None:
        links = links[:limit]

    output_dir.mkdir(parents=True, exist_ok=True)
    images_dir = output_dir / "images"
    if download_images:
        images_dir.mkdir(parents=True, exist_ok=True)

    records: list[CardRecord] = []
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {pool.submit(parse_card_page, link, images_dir, download_images): link for link in links}
        for future in as_completed(futures):
            link = futures[future]
            try:
                records.append(future.result())
            except Exception as exc:
                print(f"[warn] failed to scrape {link}: {exc}", file=sys.stderr)

    records.sort(key=lambda record: (int(record.number), record.name))
    payload = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "pkmncards",
        "set": {
            "id": "ascended-heroes",
            "name": "Ascended Heroes",
            "code": "ASC",
            "mainSetSize": 217,
            "totalSetSize": 295,
        },
        "cards": [asdict(record) for record in records],
    }
    (output_dir / "cards.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")

    if download_images:
        written_images = {
            Path(record.localImagePath).name
            for record in records
            if record.localImagePath
        }
        for existing_image in images_dir.glob("*.png"):
            if existing_image.name not in written_images:
                existing_image.unlink()

    return payload


def parse_args(argv: Iterable[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Scrape Ascended Heroes card metadata (and optionally images).")
    parser.add_argument(
        "--output-dir",
        default="public/data/ascended-heroes",
        help="Directory where cards.json (and images/, if downloaded) will be written.",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=DEFAULT_DELAY,
        help=f"Minimum seconds between any two requests (default {DEFAULT_DELAY}).",
    )
    parser.add_argument("--limit", type=int, default=None, help="Only scrape the first N cards.")
    parser.add_argument("--workers", type=int, default=1, help="Parallel worker count (still rate limited).")
    parser.add_argument(
        "--with-images",
        action="store_true",
        help="Also download card images into <output-dir>/images (gitignored). Off by default.",
    )
    parser.add_argument("--debug-url", default=None, help="Print normalized text lines for one card URL.")
    return parser.parse_args(list(argv))


def main(argv: Iterable[str]) -> int:
    args = parse_args(argv)
    if args.debug_url:
        debug_card_page(args.debug_url)
        return 0

    payload = scrape(
        output_dir=Path(args.output_dir),
        delay=args.delay,
        limit=args.limit,
        workers=args.workers,
        download_images=args.with_images,
    )
    print(
        f"Scraped {len(payload['cards'])} Ascended Heroes cards into {args.output_dir}",
        file=sys.stdout,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
