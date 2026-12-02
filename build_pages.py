"""Build the public SevenNews edition from publisher feeds for GitHub Pages."""

import argparse
import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from feeds import MAX_PDF, SCIENCE_DAILY_SOURCES, article_body, arxiv_abstract, arxiv_pdf, fetch
from sevennews import DEFAULT_TOPICS, ROOT, climate_region, collect_feeds
from newspaper_content import complete_stories, edition_day, editorial_for
from newspaper_pdf import compile_pdf
from newspaper_research import CC_BY, research_for


# Heise permits displaying its feed text with active links back to each article.
EXCERPT_SOURCES = {"heise-it", "heise-developer", "heise-security", "ct"}
ASSETS = (
    "app.js", "theme.js", "pages.js", "recall.js", "learn.js", "geography.js",
    "java-problems.js", "java-practice.js", "java-worker.js", "java-runtime-license.txt",
    "compiler.wasm", "compiler.wasm-runtime.js", "compile-classlib-teavm.bin", "runtime-classlib-teavm.bin",
    "geography-data.json", "styles.css", "sven-mark.png", "favicon.ico",
    "newspaper.js", "newspaper.css", "archaeopteryx.jpg",
)
PUBLIC_FIELDS = ("id", "title", "source", "category", "date", "kind", "tags", "url", "locked")
OUTPUT_FILES = {*ASSETS, "index.html", "briefing.json", "edition.pdf", ".nojekyll"}
LEGACY_ASSETS = {"editorial.js"}
PAPER_FILENAME = re.compile(r"paper-[a-f0-9]{24}\.pdf")


def public_edition(results, instant):
    articles = {}
    sources = []
    for source, entries, error in results:
        days = {"fossil-record": 30, "world-in-data": 14}.get(source["id"], 7)
        sources.append({
            **{key: source[key] for key in ("id", "name", "category", "language")},
            "count": len(entries), "error": error,
        })
        for entry in entries:
            region = climate_region(entry)
            cutoff = instant - timedelta(days=max(days, 21) if region else days)
            if not entry["date"] or datetime.fromisoformat(entry["date"]) < cutoff:
                continue
            story = {key: entry[key] for key in PUBLIC_FIELDS}
            if region:
                story["climateRegion"] = region
            science_daily = source["id"] in SCIENCE_DAILY_SOURCES
            permitted_summary = source["id"] in EXCERPT_SOURCES or (
                science_daily and urlsplit(story["url"]).path.startswith("/releases/")
            )
            story["summary"] = entry["summary"] if permitted_summary else ""
            if science_daily:
                story.update(directSource=True, sourceCredit="Science Daily")
            if source["id"] == "arxiv" and not story["locked"] and (pdf := arxiv_pdf(story["url"])):
                story.update(summary=arxiv_abstract(entry["summary"]), pdf=pdf)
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


def add_public_readings(results, edition, instant):
    published = {entry["id"]: entry for entry in edition["articles"]}
    owid = []
    papers = {}

    def load(story):
        source_id = story["source_id"]
        address = urlsplit(story["url"])
        if source_id == "world-in-data" and address.hostname == "ourworldindata.org":
            reading = article_body(story, ("ourworldindata.org",), "", printable=True)
            if reading["mode"] == "full" and reading.get("author"):
                return {**reading, "license": CC_BY}, None
        if source_id == "fossil-record" and address.hostname == "fr.pensoft.net":
            reading = article_body(story, ("pensoft.net",), "")
            if reading.get("license") == CC_BY and reading.get("author"):
                try:
                    data, _, _ = fetch(reading["pdf"], ("pensoft.net",), MAX_PDF, "application/pdf")
                    if data.startswith(b"%PDF-"):
                        return reading, data
                except (OSError, ValueError):
                    pass
                return reading, None
        return {}, None

    candidates = []
    for source, entries, _ in results:
        if source["id"] not in {"world-in-data", "fossil-record"}:
            continue
        recent = [story for story in entries if story["id"] in published and not story["locked"]]
        candidates.extend(recent[:4] if source["id"] == "fossil-record" else recent)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for story, (reading, pdf_data) in zip(candidates, pool.map(load, candidates)):
            if not reading:
                continue
            entry = published[story["id"]]
            entry.update(author=reading["author"], license=reading["license"])
            if reading["mode"] == "full":
                entry.update(blocks=reading["blocks"], summary=story["summary"])
                owid.append({**story, **reading})
            else:
                entry.update(summary=reading["summary"], pdfSource=reading["pdf"])
                filename = f"paper-{entry['id']}.pdf"
                if pdf_data and PAPER_FILENAME.fullmatch(filename):
                    entry["pdf"] = filename
                    papers[filename] = pdf_data
    return complete_stories(owid, instant, lambda story: story), papers


def write_site(output, edition, stories, papers):
    output.mkdir(parents=True, exist_ok=True)
    if any((path.name not in OUTPUT_FILES | LEGACY_ASSETS and not PAPER_FILENAME.fullmatch(path.name))
           or path.is_symlink() or not path.is_file()
           for path in output.iterdir()):
        raise ValueError("Build into an empty directory or a previous SevenNews Pages output.")
    day = edition_day(datetime.fromisoformat(edition["lastRefresh"]))
    pdf = compile_pdf(day, stories, edition["research"]["paper"])
    for name in LEGACY_ASSETS:
        (output / name).unlink(missing_ok=True)
    for path in output.glob("paper-*.pdf"):
        if path.name not in papers and PAPER_FILENAME.fullmatch(path.name):
            path.unlink()
    for name, data in papers.items():
        (output / name).write_bytes(data)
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
    stories, papers = add_public_readings(results, edition, instant)
    write_site(args.output, edition, stories, papers)
    print(f"Built {len(edition['articles'])} public story entries in {args.output}.")
