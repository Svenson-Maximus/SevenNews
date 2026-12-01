"""Collect a balanced, attributed Book of the Day catalog from English Wikipedia."""

import json
import re
import time
import unicodedata
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from itertools import zip_longest
from pathlib import Path
from random import Random
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent
CATALOG = ROOT / "books.json"
API = "https://en.wikipedia.org/w/api.php"
USER_AGENT = "SevenNews/1.0 (https://github.com/Svenson-Maximus/SevenNews)"
GROUPS = {
    "Philosophy": ("Philosophy books",),
    "Science": ("Popular science books", "Books about the history of science", "Books about mathematics"),
    "Evolution": ("Books about evolution",),
    "Computing": ("Computer science books",),
    "Mind and behaviour": ("Psychology books", "Neuroscience books", "Books about cognition"),
    "History": ("History books about World War II", "History books about the United States",
                "Books about historiography", "History books"),
    "Economics": ("Economics books",),
    "Society": ("Sociology books", "Books about international relations"),
    "Anthropology": ("Anthropology books",),
    "Environment": ("Environmental non-fiction books",),
}
BOOK = re.compile(r"\b(?:book|treatise|essay|monograph|textbook|pamphlet|dialogue|nonfiction|non-fiction|volume)\b", re.I)
NOT_A_BOOK = re.compile(r"\b(?:series of books|book award|publishing imprint|academic journal|disambiguation page)\b", re.I)
RECENT_INTEREST = re.compile(
    r"\b(?:AI|artificial intelligence|technology|digital|philosoph\w*|history|historian|politic\w*|econom\w*|"
    r"evolution|science|psycholog\w*|neuroscience|environment\w*|climate|archaeolog\w*|"
    r"anthropolog\w*|sociolog\w*|democracy|language|medicine|cultur\w*)\b", re.I,
)
RECENT_FIRST = {"Empire of AI", "The AI Con", "Nexus (Harari book)", "Nexus (book)", "The Anxious Generation",
                "Abundance (Klein and Thompson book)", "The Sirens' Call (book)", "Supremacy (book)"}


def api(**parameters):
    query = urlencode({"action": "query", "format": "json", "formatversion": "2", **parameters})
    request = Request(API + "?" + query, headers={"User-Agent": USER_AGENT})
    for attempt in range(2):
        try:
            with urlopen(request, timeout=22) as response:
                data = json.load(response)
            if "query" not in data:
                raise ValueError(f"Wikipedia query failed: {data.get('error', {}).get('code', 'unknown')}")
            return data["query"]
        except (URLError, TimeoutError) as error:
            if attempt or (isinstance(error, HTTPError) and error.code not in {429, 500, 502, 503, 504}):
                raise
            time.sleep(2)


def members(category):
    result = api(list="categorymembers", cmtitle="Category:" + category, cmnamespace="0", cmtype="page", cmlimit="500")
    return [page for page in result["categorymembers"] if not page["title"].lower().startswith(("list of ", "bibliography of "))]


def title_key(title):
    return "".join(char for char in unicodedata.normalize("NFKC", title).casefold() if char.isalnum())


def excerpts(value):
    paragraphs = []
    for raw in value.splitlines():
        line = " ".join(raw.split())
        if not line:
            continue
        if len(line) > 720:
            # Prefer a complete sentence near the limit when one is available.
            stop = list(re.finditer(r"[.!?](?=\s)", line[:720]))
            line = line[:stop[-1].end()] if stop and stop[-1].end() > 350 else line[:720].rsplit(" ", 1)[0] + "…"
        paragraphs.append(line)
        if len(paragraphs) == 2:
            break
    return paragraphs


def entry(page, candidate):
    text = page.get("extract", "").strip()
    lead = text[:650]
    if len(lead.split()) < 36 or not BOOK.search(lead) or NOT_A_BOOK.search(lead) or "disambiguation" in page.get("pageprops", {}):
        return None
    if candidate.get("year") and not RECENT_INTEREST.search(text):
        return None
    title = re.sub(r"\s+\([^()]*\bbook\)$", "", page["title"])
    revision = page.get("lastrevid")
    if not revision:
        return None
    return {"id": page["pageid"], "title": title, "topic": candidate["topic"],
            "revision": revision, "paragraphs": excerpts(text),
            **({"year": candidate["year"]} if candidate.get("year") else {})}


def batches(items, size):
    return [items[index:index + size] for index in range(0, len(items), size)]


def validate(pool, candidates, used_ids, used_titles, limit):
    selected = []
    candidates = list({page["pageid"]: page for page in candidates if page["pageid"] not in used_ids}.values())

    def read_batch(items):
        result = api(pageids="|".join(str(page["pageid"]) for page in items), prop="extracts|info|pageprops",
                     exintro="1", explaintext="1", exlimit="max")
        pages = {page["pageid"]: page for page in result["pages"] if "pageid" in page}
        return [entry(pages[item["pageid"]], item) for item in items if item["pageid"] in pages]

    for chunk in batches(candidates, 60):
        for result in pool.map(read_batch, batches(chunk, 20)):
            for book in filter(None, result):
                key = title_key(book["title"])
                if key in used_titles:
                    continue
                used_titles.add(key)
                used_ids.add(book["id"])
                selected.append(book)
                if len(selected) == limit:
                    return selected
    return selected


def main():
    today = datetime.now(ZoneInfo("Europe/Zurich")).date()
    previous = json.loads(CATALOG.read_text(encoding="utf-8")) if CATALOG.exists() else {"start": str(today), "books": []}
    old = previous["books"]
    used_ids = {book["id"] for book in old}
    used_titles = {title_key(book["title"]) for book in old}
    shuffle = Random(7)
    year_categories = {f"{year} non-fiction books": year for year in range(today.year, today.year - 3, -1)}
    category_topics = {category: topic for topic, categories in GROUPS.items() for category in categories}
    names = [*year_categories, *category_topics]
    with ThreadPoolExecutor(max_workers=3) as pool:
        listed = dict(zip(names, pool.map(members, names), strict=True))
        recent = []
        for category, year in year_categories.items():
            pages = listed[category]
            shuffle.shuffle(pages)
            recent.extend({**page, "topic": "Recent nonfiction", "year": year} for page in pages)
        recent.sort(key=lambda page: page["title"] not in RECENT_FIRST)
        newest = validate(pool, recent, used_ids, used_titles, 18 if old else 82)
        queues = {topic: [] for topic in GROUPS}
        for category, topic in category_topics.items():
            queues[topic].extend({**page, "topic": topic} for page in listed[category])
        for queue in queues.values():
            shuffle.shuffle(queue)
        balanced = [page for row in zip_longest(*queues.values()) for page in row if page]
        established = validate(pool, balanced, used_ids, used_titles, 110 if old else 765)

    newest, established = deque(newest), deque(established)
    ordered = []
    while newest or established:
        if newest and (len(ordered) % 9 == 0 or not established):
            ordered.append(newest.popleft())
        else:
            ordered.append(established.popleft())
    books = [*old, *ordered]
    if len(books) < 731:
        raise ValueError(f"Only {len(books)} distinct books passed validation. The catalog was left alone.")
    if not ordered:
        print("The API returned no additional books.")
        return
    lines = [json.dumps({"start": previous["start"]}, ensure_ascii=False)[:-1] + ', "books": [']
    lines += ["  " + json.dumps(book, ensure_ascii=False, separators=(",", ":")) + ("," if i + 1 < len(books) else "")
              for i, book in enumerate(books)]
    lines.append("]}")
    staged = CATALOG.with_suffix(".json.tmp")
    staged.write_text("\n".join(lines) + "\n", encoding="utf-8")
    staged.replace(CATALOG)
    print(f"Saved {len(books)} distinct books, including {sum('year' in book for book in books)} recent releases.")


if __name__ == "__main__":
    main()
