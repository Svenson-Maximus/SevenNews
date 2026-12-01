"""Build the public SevenNews edition from publisher feeds for GitHub Pages."""

import argparse
import json
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from feeds import SCIENCE_DAILY_SOURCES, article_body
from sevennews import DEFAULT_TOPICS, ROOT, collect_feeds
from newspaper_content import complete_stories, edition_day, editorial_for
from newspaper_pdf import compile_pdf
from newspaper_research import CC_BY, research_for


# Heise permits displaying its feed text with active links back to each article.
EXCERPT_SOURCES = {"heise-it", "heise-developer", "heise-security", "ct"}
ASSETS = (
    "app.js", "theme.js", "pages.js", "recall.js", "learn.js", "geography.js",
    "geography-data.json", "styles.css", "sven-mark.png", "favicon.ico",
    "newspaper.js", "newspaper.css", "archaeopteryx.jpg",
)
PUBLIC_FIELDS = ("id", "title", "source", "category", "date", "kind", "tags", "url", "locked")
OUTPUT_FILES = {*ASSETS, "index.html", "briefing.json", "edition.pdf", ".nojekyll"}
LEGACY_ASSETS = {"editorial.js"}


def public_edition(results, instant):
    articles = {}
    sources = []
    cutoff = instant - timedelta(days=7)
    for source, entries, error in results:
        sources.append({
            **{key: source[key] for key in ("id", "name", "category", "language")},
            "count": len(entries), "error": error,
        })
        for entry in entries:
            if not entry["date"] or datetime.fromisoformat(entry["date"]) < cutoff:
                continue
            story = {key: entry[key] for key in PUBLIC_FIELDS}
            science_daily = source["id"] in SCIENCE_DAILY_SOURCES
            permitted_summary = source["id"] in EXCERPT_SOURCES or (
                science_daily and urlsplit(story["url"]).path.startswith("/releases/")
            )
            story["summary"] = entry["summary"] if permitted_summary else ""
            if science_daily:
                story.update(directSource=True, sourceCredit="Science Daily")
            articles[entry["id"]] = story
    if not articles:
        raise ValueError("No recent stories were collected. The previous published edition should stay live.")
    day = edition_day(instant)
    return {
        "lastRefresh": instant.isoformat(timespec="seconds"),
        "articles": sorted(articles.values(), key=lambda story: story["date"], reverse=True),
        "sources": sources,
        "editorial": editorial_for(day),
        "research": research_for(day),
        "defaultTopics": [
            {"id": index, "name": name, "keywords": keywords, "boost": boost}
            for index, (name, keywords, boost) in enumerate(DEFAULT_TOPICS, 1)
        ],
    }


def public_print_stories(results, instant):
    # OWID licenses its own articles; give the author credit and omit third-party figures.
    def reading(story):
        result = article_body(story, ("ourworldindata.org",), "", printable=True)
        if result["mode"] == "full" and result.get("author"):
            return {**story, **result, "license": CC_BY}
        return None

    licensed = [
        entry for source, entries, _ in results if source["id"] == "world-in-data"
        for entry in entries if urlsplit(entry["url"]).hostname == "ourworldindata.org"
        and not urlsplit(entry["url"]).path.startswith(("/grapher/", "/data/"))
    ]
    return complete_stories(licensed, instant, reading)


def write_site(output, edition, stories):
    output.mkdir(parents=True, exist_ok=True)
    if any(path.name not in OUTPUT_FILES | LEGACY_ASSETS or path.is_symlink() or not path.is_file()
           for path in output.iterdir()):
        raise ValueError("Build into an empty directory or a previous SevenNews Pages output.")
    day = edition_day(datetime.fromisoformat(edition["lastRefresh"]))
    pdf = compile_pdf(day, stories, edition["research"]["paper"])
    for name in LEGACY_ASSETS:
        (output / name).unlink(missing_ok=True)
    for name in ASSETS:
        shutil.copyfile(ROOT / "web" / name, output / name)
    index = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    # Both scripts are deferred and execute in document order.
    index = index.replace(
        '<script src="app.js" defer></script>',
        '<script src="pages.js" defer></script>\n  <script src="app.js" defer></script>',
    )
    (output / "index.html").write_text(index, encoding="utf-8")
    (output / "briefing.json").write_text(json.dumps(edition, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (output / "edition.pdf").write_bytes(pdf)
    (output / ".nojekyll").touch()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    results = collect_feeds()
    instant = datetime.now(timezone.utc)
    edition = public_edition(results, instant)
    write_site(args.output, edition, public_print_stories(results, instant))
    print(f"Built {len(edition['articles'])} public story entries in {args.output}.")
