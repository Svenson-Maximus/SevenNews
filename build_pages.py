"""Build the public SevenNews edition from publisher feeds for GitHub Pages."""

import argparse
import json
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sevennews import DEFAULT_TOPICS, ROOT, collect_feeds
from newspaper_research import research_for


# Heise permits displaying its feed text with active links back to each article.
EXCERPT_SOURCES = {"heise-it", "heise-developer", "heise-security", "ct"}
ASSETS = (
    "app.js", "theme.js", "pages.js", "recall.js", "learn.js", "geography.js",
    "geography-data.json", "styles.css", "sven-mark.png", "favicon.ico",
    "editorial.js", "newspaper.js", "newspaper.css", "archaeopteryx.jpg",
)
PUBLIC_FIELDS = ("id", "title", "source", "category", "date", "kind", "tags", "url", "locked")
OUTPUT_FILES = {*ASSETS, "index.html", "briefing.json", ".nojekyll"}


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
            story["summary"] = entry["summary"] if source["id"] in EXCERPT_SOURCES else ""
            articles[entry["id"]] = story
    if not articles:
        raise ValueError("No recent stories were collected. The previous published edition should stay live.")
    return {
        "lastRefresh": instant.isoformat(timespec="seconds"),
        "articles": sorted(articles.values(), key=lambda story: story["date"], reverse=True),
        "sources": sources,
        "research": research_for(instant.date()),
        "defaultTopics": [
            {"id": index, "name": name, "keywords": keywords, "boost": boost}
            for index, (name, keywords, boost) in enumerate(DEFAULT_TOPICS, 1)
        ],
    }


def write_site(output, edition):
    output.mkdir(parents=True, exist_ok=True)
    if any(path.name not in OUTPUT_FILES or path.is_symlink() or not path.is_file()
           for path in output.iterdir()):
        raise ValueError("Build into an empty directory or a previous SevenNews Pages output.")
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
    (output / ".nojekyll").touch()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    results = collect_feeds()
    edition = public_edition(results, datetime.now(timezone.utc))
    write_site(args.output, edition)
    print(f"Built {len(edition['articles'])} public story entries in {args.output}.")
