"""Shared editorial calendar and selection of complete print articles."""

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlencode
from zoneinfo import ZoneInfo

from feeds import fetch


ROOT = Path(__file__).resolve().parent
EPOCH = datetime(1970, 1, 1).date()
SLOTS = {"Switzerland": 1, "World": 2, "Technology": 2, "Science": 1, "History": 1, "Paleontology": 1}
PREFERRED = {"Science": "ScienceDaily", "Paleontology": "ScienceDaily Paleontology", "History": "Swiss National Museum"}
TECHNOLOGY = re.compile(
    r"\b(?:AI|KI|software|linux|kernel|models?|modelle?|machine learning|inference|llm|benchmark|"
    r"security|compiler|datenbank|rechenzentrum|processor|open.source|programming|networks?|algorithm)\b", re.I,
)
PROMOTION = re.compile(
    r"\b(?:advertorial|sponsored|giveaway|deals?|podcast|newsletter|gewinnspiel|anzeige|angebot|"
    r"livestream|buying guide|review|testbericht)\b", re.I,
)
PUBLIC_INTEREST = {
    "Switzerland": re.compile(r"\b(?:abstimmung|bundesrat|nationalrat|ständerat|gesetz|referendum|wahl|kanton)\b", re.I),
    "World": re.compile(r"\b(?:election|government|parliament|negotiations|peace|trade|climate|ceasefire|treaty|court)\b", re.I),
    "Technology": re.compile(r"\b(?:linux|security|software|semiconductor|benchmark|patch|regulation|research|forschung)\b", re.I),
}
WIKIPEDIA = "https://en.wikipedia.org"
WIKI_LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/"
READING_LABELS = {"history": "Daily history", "evolution": "Evolution and genetics"}
WIKI_HEADING = re.compile(r"^(={2,6})\s*(.*?)\s*\1$")
WIKI_END_MATTER = {"see also", "references", "notes", "footnotes", "bibliography", "further reading", "external links"}


@lru_cache(maxsize=1)
def editorial_calendar():
    return json.loads((ROOT / "editorial.json").read_text(encoding="utf-8"))


def edition_day(instant):
    return instant.astimezone(ZoneInfo("Europe/Zurich")).date()


@lru_cache(maxsize=1)
def book_catalog():
    try:
        catalog = json.loads((ROOT / "books.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return EPOCH, []
    return date.fromisoformat(catalog["start"]), catalog["books"]


def book_of_day(day):
    start, books = book_catalog()
    return books[(day - start).days % len(books)] if books else None


def editorial_for(day):
    calendar = editorial_calendar()
    index = (day - EPOCH).days
    ideas, fossils, knowledge = (calendar[key] for key in ("ideas", "fossils", "knowledge"))
    edition = {
        **ideas[index % len(ideas)],
        "fossil": fossils[index % len(fossils)],
        "fossilImage": index % len(fossils) == 0,
        "knowledge": knowledge[(index + index // 4) % len(knowledge)],
        "readingPools": calendar["readingPools"],
    }
    book = book_of_day(day)
    if book:
        subtitle = book["topic"] + (f" · {book['year']}" if "year" in book else "")
        edition["book"] = [book["title"], subtitle, f"{WIKIPEDIA}/w/index.php?oldid={book['revision']}", *book["paragraphs"]]
        edition["bookCredit"] = {"label": "Wikipedia contributors", "license": WIKI_LICENSE}
    return edition


def reading_features(day, words):
    """Fetch complete paragraphs of the daily reads for editions that have room."""
    pools = editorial_calendar()["readingPools"]
    index = (day - EPOCH).days

    def fetch_article(subject, titles):
        title = titles[index % len(titles)]
        query = urlencode({
            "action": "query", "titles": title, "redirects": "1", "prop": "extracts|info",
            "explaintext": "1", "exsectionformat": "wiki", "format": "json", "formatversion": "2",
        })
        try:
            data, _, _ = fetch(WIKIPEDIA + "/w/api.php?" + query, ("en.wikipedia.org",), 1_500_000, "application/json")
            page = json.loads(data)["query"]["pages"][0]
            extract = page["extract"]
        except (OSError, ValueError, KeyError, IndexError):
            return None
        url = WIKIPEDIA + (f"/w/index.php?oldid={page['lastrevid']}" if page.get("lastrevid")
                           else "/wiki/" + quote(page["title"].replace(" ", "_")))
        blocks = []
        word_count = 0
        for line in extract.splitlines():
            text = line.strip()
            if not text:
                continue
            heading = WIKI_HEADING.fullmatch(text)
            if heading:
                title_text = heading[2].strip()
                if title_text.lower() in WIKI_END_MATTER:
                    break
                blocks.append({"type": "h2", "text": title_text})
            else:
                blocks.append({"type": "p", "text": text})
                word_count += len(text.split())
        return {"category": READING_LABELS[subject], "title": page["title"], "url": url,
                "blocks": blocks, "words": word_count} if word_count else None

    with ThreadPoolExecutor(max_workers=2) as pool:
        articles = [article for article in pool.map(lambda item: fetch_article(*item), pools.items()) if article]
    if not articles:
        return []
    budget = words // len(articles)
    remainder = sum(max(0, budget - article["words"]) for article in articles)
    for article in articles:
        selected = []
        count = 0
        for block in article["blocks"]:
            if count >= budget + remainder:
                break
            selected.append(block)
            if block["type"] == "p":
                count += len(block["text"].split())
        article["blocks"] = selected
    return articles


def complete_stories(articles, instant, load_story):
    """Choose only complete article bodies, keeping their last paragraph intact."""
    def in_category(category, limit):
        fresh = instant - timedelta(days=1)
        cutoff = instant - timedelta(days=14 if category == "History" else 7)
        interest = PUBLIC_INTEREST.get(category)
        ranked = []
        for story in articles:
            if (story["category"] != category or story["kind"] != "Article" or story.get("starter")
                    or story.get("locked") or story.get("rating", 0) < 0 or PROMOTION.search(story["title"])):
                continue
            if category == "Technology" and not TECHNOLOGY.search(" ".join([story["title"], *story["tags"]])):
                continue
            try:
                published = datetime.fromisoformat(story["date"])
            except ValueError:
                continue
            if published.tzinfo is None or not cutoff <= published <= instant:
                continue
            score = 2 * (published >= fresh) + 3 * (story["source"] == PREFERRED.get(category))
            score += bool(interest and interest.search(story["title"]))
            ranked.append((score, published, story))
        ranked.sort(key=lambda entry: entry[:2], reverse=True)
        chosen = []
        titles = set()
        for _, _, candidate in ranked[:7]:
            key = re.sub(r"\W+", "", candidate["title"].casefold())
            if key in titles:
                continue
            story = load_story(candidate)
            if not story or story.get("mode") != "full":
                continue
            words = sum(len(block["text"].split()) for block in story.get("blocks", []))
            if words < 120 or (category == "Technology" and words > 1600):
                continue
            chosen.append(story)
            titles.add(key)
            if len(chosen) == limit:
                break
        return category, chosen

    with ThreadPoolExecutor(max_workers=len(SLOTS)) as pool:
        return dict(pool.map(lambda slot: in_category(*slot), SLOTS.items()))
