"""Shared editorial calendar and selection of complete print articles."""

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo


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


@lru_cache(maxsize=1)
def editorial_calendar():
    return json.loads((ROOT / "editorial.json").read_text(encoding="utf-8"))


def edition_day(instant):
    return instant.astimezone(ZoneInfo("Europe/Zurich")).date()


def editorial_for(day):
    calendar = editorial_calendar()
    index = (day - EPOCH).days
    ideas, fossils, knowledge = (calendar[key] for key in ("ideas", "fossils", "knowledge"))
    return {
        **ideas[index % len(ideas)],
        "fossil": fossils[index % len(fossils)],
        "fossilImage": index % len(fossils) == 0,
        "knowledge": knowledge[(index + index // 4) % len(knowledge)],
    }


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
