"""SevenNews's local web server, article store, and recommendation feed."""

import json
import os
import re
import sqlite3
import sys
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import zip_longest
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree.ElementTree import ParseError

import feeds
from newspaper_research import research_for
from newspaper_content import complete_stories, edition_day, editorial_for
from newspaper_pdf import compile_pdf


ROOT = Path(__file__).resolve().parent
SOURCE_LIST = json.loads((ROOT / "sources.json").read_text(encoding="utf-8"))
SOURCES = {source["id"]: source for source in SOURCE_LIST}
EDITION = json.loads((ROOT / "edition.json").read_text(encoding="utf-8"))
for story in EDITION:
    story.update(id=feeds.article_id(story["url"]), starter=True, kind=story.get("kind", "Article"))

DEFAULT_TOPICS = (
    ("AI", "artificial intelligence, KI, machine learning, maschinelles Lernen, LLM", 3),
    ("Computer science", "Informatik, software, programming, Linux, security, Open Source", 3),
    ("Paleontology", "palaeontology, Paläontologie, fossil, fossils, dinosaur, dinosaurs, Fossilien", 3),
)
DAILY_STORY_LIMIT = 42
SECTION_LIMITS = {"switzerland": 9, "world": 11, "learn": 8, "interests": 14}
CLIMATE_TERMS = re.compile(
    r"\b(?:climate (?:change|crisis|policy|science|action|adaptation|summit|risk|finance)|"
    r"global warming|greenhouse gas\w*|(?:carbon|methane|co₂|co2) emissions?|"
    r"biodiversit\w*|deforestation|(?:nature|wildlife) conservation|wildfires?|flood(?:s|ing)?|"
    r"renewable energy|heatwaves?|(?:record|extreme) heat|coral bleaching|sea[- ]level rise|"
    r"klimawandel|klimaschutz|klimakrise|klimapolitik|klimaanpassung|klimakonferenz|"
    r"klimaziel\w*|erwärmung|treibhausgas\w*|gletscher(?:schwund|schmelze|rückgang|verlust|bilanz|masse)|hochwasser\w*|"
    r"(?:glaciers?|gletscher)\b[^.!?]{0,40}\b(?:melt\w*|retreat\w*|shrink\w*|loss|schmelz\w*|schrumpf\w*)|"
    r"(?:melting|retreating|shrinking|schmelzend\w*|schrumpfend\w*) (?:glaciers?|gletscher)|"
    r"überschwemmung\w*|waldbr\w*|hitzewell\w*|artenschutz)\b",
    re.I,
)
CLIMATE_TAGS = {"climate", "environment", "klima", "umwelt", "klima & umwelt", "klima und umwelt"}
SWISS_CLIMATE_TERMS = re.compile(r"\b(?:switzerland|swiss|schweiz\w*|suisse|svizzera)\b", re.I)
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/theme.js": ("theme.js", "text/javascript; charset=utf-8"),
    "/recall.js": ("recall.js", "text/javascript; charset=utf-8"),
    "/learn.js": ("learn.js", "text/javascript; charset=utf-8"),
    "/geography.js": ("geography.js", "text/javascript; charset=utf-8"),
    "/java-problems.js": ("java-problems.js", "text/javascript; charset=utf-8"),
    "/java-practice.js": ("java-practice.js", "text/javascript; charset=utf-8"),
    "/java-worker.js": ("java-worker.js", "text/javascript; charset=utf-8"),
    "/java-runtime-license.txt": ("java-runtime-license.txt", "text/plain; charset=utf-8"),
    "/compiler.wasm": ("compiler.wasm", "application/wasm"),
    "/compiler.wasm-runtime.js": ("compiler.wasm-runtime.js", "text/javascript; charset=utf-8"),
    "/compile-classlib-teavm.bin": ("compile-classlib-teavm.bin", "application/octet-stream"),
    "/runtime-classlib-teavm.bin": ("runtime-classlib-teavm.bin", "application/octet-stream"),
    "/geography-data.json": ("geography-data.json", "application/json; charset=utf-8"),
    "/newspaper.js": ("newspaper.js", "text/javascript; charset=utf-8"),
    "/newspaper.css": ("newspaper.css", "text/css; charset=utf-8"),
    "/archaeopteryx.jpg": ("archaeopteryx.jpg", "image/jpeg"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/sven-mark.png": ("sven-mark.png", "image/png"),
    "/favicon.ico": ("favicon.ico", "image/x-icon"),
}
LOCAL_HOST = re.compile(r"(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?", re.I)
STORY_STOP_WORDS = set("the and for with from this that der die das den dem ein eine und mit von zum für sur les une des".split())


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def configured_origin(value):
    value = value.strip()
    if not value:
        return ""
    parsed = urlsplit(value)
    if (parsed.scheme != "https" or parsed.path not in ("", "/") or parsed.query or parsed.fragment
            or not re.fullmatch(r"[a-z0-9.-]+(?::\d{1,5})?", parsed.netloc, re.I)
            or parsed.port == 0):
        raise ValueError("SEVENNEWS_ORIGIN must be an HTTPS address without a path, query, or fragment.")
    return "https://" + parsed.netloc.lower().removesuffix(":443")


def normalized(value):
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(char for char in value if not unicodedata.combining(char))
    return " ".join(re.findall(r"[^\W_]+|\+", value, flags=re.UNICODE))


def topic_matches(article, topic):
    article_text = " " + normalized(" ".join([
        article["title"], article["category"], " ".join(article.get("tags", [])), article.get("summary", "")
    ])) + " "
    phrases = [topic["name"], *topic["keywords"].split(",")]
    return any(" " + normalized(phrase) + " " in article_text for phrase in phrases if normalized(phrase))


def score(article, matches, category_scores, feedback):
    freshness = 0
    if article.get("date"):
        age = max(0, (date.today() - date.fromisoformat(article["date"][:10])).days)
        freshness = 30 / (1 + age / 3)
    boost = sum((1, 7, 16)[topic["boost"] - 1] for topic in matches[:4])
    return freshness + boost + category_scores.get(article["category"], 0) + feedback.get("rating", 0) * 18


def headline_words(article):
    return {word for word in normalized(article["title"]).split() if len(word) > 2} - STORY_STOP_WORDS


def related_stories(article, candidates):
    words = headline_words(article)
    if len(words) < 4:
        return []
    results = {}
    for candidate in candidates:
        if candidate["source"] == article["source"] or candidate["category"] != article["category"]:
            continue
        if not article.get("date") or not candidate.get("date"):
            continue
        distance = abs((date.fromisoformat(candidate["date"][:10]) - date.fromisoformat(article["date"][:10])).days)
        if distance > 3:
            continue
        other = headline_words(candidate)
        similarity = len(words & other) / len(words | other)
        if similarity >= 0.60 and (candidate["source"] not in results or results[candidate["source"]][0] < similarity):
            results[candidate["source"]] = (similarity, candidate)
    return [item[1] for item in sorted(results.values(), key=lambda item: -item[0])[:6]]


def climate_region(article):
    category = article["category"]
    title = article["title"]
    if category == "Climate":
        region = SOURCES.get(article.get("source_id"), {}).get("region")
        return region or ("switzerland" if SWISS_CLIMATE_TERMS.search(title) else "global")
    if category in ("Switzerland", "World", "Science"):
        tags = article.get("tags", [])
        if CLIMATE_TAGS.intersection(tag.casefold() for tag in tags) or CLIMATE_TERMS.search(
            " ".join((title, *tags))
        ):
            return "switzerland" if category == "Switzerland" or SWISS_CLIMATE_TERMS.search(title) else "global"
    return ""


def article_card(article):
    fields = ("id", "title", "source", "category", "date", "summary", "tags", "kind", "starter", "vote")
    card = {field: article[field] for field in fields if field in article}
    if article.get("source_id") == "arxiv":
        card["summary"] = feeds.arxiv_abstract(card["summary"])
    if region := climate_region(article):
        card["climateRegion"] = region
    return card


def briefing_section(story):
    if story["category"] in ("Switzerland", "World"):
        return story["category"].lower()
    if story["category"] in ("Science", "History", "Climate"):
        return "learn"
    return "interests"


def spread_sources(stories):
    by_source = {}
    for story in stories:
        by_source.setdefault(story["source"], []).append(story)
    return [story for row in zip_longest(*by_source.values()) for story in row if story is not None]


def build_briefing(cards, instant):
    day_start = instant - timedelta(days=1)
    week_start = instant - timedelta(days=7)
    fresh, recent, starter = [], [], []
    for card in cards:
        if card.get("starter"):
            starter.append(card)
        elif card.get("date"):
            published = datetime.fromisoformat(card["date"])
            if day_start <= published <= instant:
                fresh.append(card)
            elif week_start <= published < day_start:
                recent.append(card)

    seen_titles = set()
    for pool in (fresh, recent, starter):
        distinct = []
        for story in pool:
            title = normalized(story["title"])
            if title not in seen_titles:
                distinct.append(story)
                seen_titles.add(title)
        pool[:] = distinct

    fresh_spread = spread_sources(fresh)
    chosen = {section: [] for section in SECTION_LIMITS}
    remaining = {story["id"]: story for story in fresh_spread}
    for section, limit in SECTION_LIMITS.items():
        matches = [story for story in remaining.values() if briefing_section(story) == section]
        if section == "interests":
            matches = [story for story in remaining.values() if story["topics"] or briefing_section(story) == section]
        for story in matches[:limit]:
            chosen[section].append(story["id"])
            remaining.pop(story["id"])

    remaining_slots = DAILY_STORY_LIMIT - sum(map(len, chosen.values()))
    for story in list(remaining.values())[:remaining_slots]:
        chosen[briefing_section(story)].append(story["id"])
        remaining.pop(story["id"])
    extra = list(remaining)
    fresh_count = min(len(fresh), DAILY_STORY_LIMIT)
    earlier = spread_sources(recent)
    default_earlier = earlier[:DAILY_STORY_LIMIT - fresh_count]
    if not fresh and not recent and not any(not story.get("starter") for story in cards):
        for story in starter:
            chosen[briefing_section(story)].append(story["id"])
    return {
        "sections": chosen,
        "freshCount": fresh_count,
        "availableFresh": len(fresh),
        "earlier": [story["id"] for story in default_earlier],
        "extra": extra,
    }


def collect_feeds():
    def check(source):
        try:
            return source, feeds.feed_articles(source), ""
        except (OSError, ValueError, ParseError) as error:
            code = getattr(error, "code", None)
            return source, [], f"Publisher returned HTTP {code}." if code else "Feed unavailable."

    with ThreadPoolExecutor(max_workers=6) as pool:
        return list(pool.map(check, SOURCE_LIST))


class SevenNews:
    def __init__(self, directory):
        directory.mkdir(parents=True, exist_ok=True)
        self.database = directory / "sevennews.sqlite"
        self.refresh_lock = threading.Lock()
        self.newspaper_lock = threading.Lock()
        self.newspaper_cache = None
        self.library = feeds.clean_url(os.environ.get("SEVENNEWS_LIBRARY_URL", ""))
        self.email = os.environ.get("SEVENNEWS_UNPAYWALL_EMAIL", "").strip()
        self.origin = configured_origin(os.environ.get("SEVENNEWS_ORIGIN", ""))
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS article (id TEXT PRIMARY KEY, published TEXT, payload TEXT);
                CREATE INDEX IF NOT EXISTS article_published ON article (published);
                CREATE TABLE IF NOT EXISTS topic (
                    id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
                    keywords TEXT NOT NULL, boost INTEGER NOT NULL CHECK (boost BETWEEN 1 AND 3)
                );
                CREATE TABLE IF NOT EXISTS feedback (
                    id TEXT PRIMARY KEY, saved INTEGER NOT NULL DEFAULT 0,
                    rating INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS reading (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """)
            if db.execute("INSERT OR IGNORE INTO meta VALUES ('initialized', 'true')").rowcount:
                db.executemany("INSERT INTO topic (name, slug, keywords, boost) VALUES (?, ?, ?, ?)",
                               [(name, normalized(name), keywords, boost) for name, keywords, boost in DEFAULT_TOPICS])

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=12)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def articles(self, db):
        cutoff = (datetime.now(timezone.utc) - timedelta(days=14)).isoformat()
        rows = db.execute("""
            WITH newest AS (SELECT id FROM article ORDER BY published DESC LIMIT 900)
            SELECT payload FROM article
            WHERE published >= ? OR id IN (SELECT id FROM newest)
            ORDER BY published DESC
        """, (cutoff,)).fetchall()
        saved_rows = db.execute("""
            SELECT article.payload FROM article JOIN feedback USING(id) WHERE feedback.saved = 1
        """).fetchall()
        stories = {story["id"]: story for story in EDITION}
        for row in (*rows, *saved_rows):
            article = json.loads(row["payload"])
            supplement = stories.get(article["id"])
            if supplement and supplement.get("coverage"):
                article.update(coverage=supplement["coverage"], vote=supplement.get("vote"))
            stories[article["id"]] = article
        return list(stories.values())

    def find_article(self, db, article_id):
        row = db.execute("SELECT payload FROM article WHERE id = ?", (article_id,)).fetchone()
        starter = next((story for story in EDITION if story["id"] == article_id), None)
        if row is None:
            return starter
        article = json.loads(row["payload"])
        if starter and starter.get("coverage"):
            article.update(coverage=starter["coverage"], vote=starter.get("vote"))
        return article

    def overview(self):
        instant = datetime.now(timezone.utc)
        with self.connect() as db:
            articles = self.articles(db)
            topics = [dict(row) for row in db.execute("SELECT id, name, keywords, boost FROM topic ORDER BY id")]
            feedback = {row["id"]: dict(row) for row in db.execute("SELECT * FROM feedback")}
            row = db.execute("SELECT value FROM meta WHERE key = 'refresh'").fetchone()
            library = db.execute("SELECT value FROM meta WHERE key = 'library'").fetchone()
        status = json.loads(row["value"]) if row else {}
        categories = {}
        for article in articles:
            preference = feedback.get(article["id"], {})
            category = article["category"]
            categories[category] = categories.get(category, 0) + preference.get("rating", 0) * 2 + preference.get("saved", 0)
        categories = {category: max(-8, min(8, value)) for category, value in categories.items()}
        counts = dict.fromkeys((topic["id"] for topic in topics), 0)
        cards = []
        for article in articles:
            matches = [topic for topic in topics if topic_matches(article, topic)]
            matches.sort(key=lambda topic: -topic["boost"])
            for topic in matches:
                counts[topic["id"]] += 1
            preference = feedback.get(article["id"], {})
            cards.append({
                **article_card(article), "topics": [topic["id"] for topic in matches],
                "saved": bool(preference.get("saved")), "rating": preference.get("rating", 0),
                "score": score(article, matches, categories, preference),
            })
        cards.sort(key=lambda card: (not card.get("starter", False), card["score"], card.get("date", "")), reverse=True)
        sources = [{"id": src["id"], "name": src["name"], "category": src["category"],
                    "language": src["language"], **status.get("sources", {}).get(src["id"], {})} for src in SOURCE_LIST]
        return {
            "articles": cards,
            "briefing": build_briefing(cards, instant),
            "editorial": editorial_for(edition_day(instant)),
            "topics": [{**topic, "count": counts[topic["id"]]} for topic in topics],
            "sources": sources, "lastRefresh": status.get("at"), "refreshing": self.refresh_lock.locked(),
            "library": library["value"] if library else self.library,
            "liveCount": sum(not card.get("starter") for card in cards),
        }

    def start_refresh(self):
        if self.refresh_lock.acquire(blocking=False):
            threading.Thread(target=self.refresh, daemon=True).start()

    def refresh(self):
        try:
            status = {"at": now(), "sources": {}}
            fetched = collect_feeds()
            with self.connect() as db:
                for source, articles, error in fetched:
                    status["sources"][source["id"]] = {"count": len(articles), "error": error}
                    db.executemany("""
                        INSERT INTO article (id, published, payload) VALUES (?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET published = excluded.published, payload = excluded.payload
                    """, [(article["id"], article["date"], json.dumps(article, ensure_ascii=False)) for article in articles])
                db.execute("INSERT OR REPLACE INTO meta VALUES ('refresh', ?)", (json.dumps(status),))
        finally:
            self.refresh_lock.release()

    def topic(self, body):
        action = body.get("action")
        topic_id = body.get("id")
        with self.connect() as db:
            if action == "delete":
                if type(topic_id) is not int or not db.execute("DELETE FROM topic WHERE id = ?", (topic_id,)).rowcount:
                    raise ValueError("Topic not found.")
                return
            name = body.get("name")
            keywords = body.get("keywords", "")
            boost = body.get("boost", 2)
            if not isinstance(name, str) or not normalized(name):
                raise ValueError("Enter a topic name.")
            name = " ".join(name.split())
            if len(name) > 64 or not isinstance(keywords, str) or len(keywords) > 320:
                raise ValueError("Use up to 64 characters for a name and 320 for keywords.")
            if type(boost) is not int or boost not in (1, 2, 3):
                raise ValueError("Choose a topic priority.")
            try:
                if action == "update":
                    changed = db.execute("UPDATE topic SET name=?, slug=?, keywords=?, boost=? WHERE id=?",
                                         (name, normalized(name), keywords.strip(), boost, topic_id)).rowcount
                    if not changed:
                        raise ValueError("Topic not found.")
                elif action == "add":
                    db.execute("INSERT INTO topic (name, slug, keywords, boost) VALUES (?, ?, ?, ?)",
                               (name, normalized(name), keywords.strip(), boost))
                else:
                    raise ValueError("Choose a topic action.")
            except sqlite3.IntegrityError as error:
                raise ValueError("You already follow that topic.") from error

    def set_feedback(self, body):
        article_id = body.get("id")
        if not isinstance(article_id, str):
            raise ValueError("Article not found.")
        with self.connect() as db:
            if not self.find_article(db, article_id):
                raise ValueError("Article not found.")
            db.execute("INSERT OR IGNORE INTO feedback (id, updated) VALUES (?, ?)", (article_id, now()))
            if "saved" in body:
                if type(body["saved"]) is not bool:
                    raise ValueError("Choose whether to save the article.")
                db.execute("UPDATE feedback SET saved=?, updated=? WHERE id=?", (body["saved"], now(), article_id))
            if "rating" in body:
                if type(body["rating"]) is not int or body["rating"] not in (-1, 0, 1):
                    raise ValueError("Choose a rating.")
                db.execute("UPDATE feedback SET rating=?, updated=? WHERE id=?", (body["rating"], now(), article_id))

    def set_library(self, body):
        value = body.get("url")
        if not isinstance(value, str) or len(value) > 1000:
            raise ValueError("Enter a valid library URL.")
        url = feeds.clean_url(value.strip())
        if value.strip() and not url:
            raise ValueError("Enter a library URL beginning with https://.")
        with self.connect() as db:
            db.execute("INSERT OR REPLACE INTO meta VALUES ('library', ?)", (url,))

    def read(self, article_id):
        with self.connect() as db:
            article = self.find_article(db, article_id)
            if article is None:
                return None
            personal_download = article.get("source_id") in feeds.SCIENCE_DAILY_SOURCES
            row = None if personal_download else db.execute("SELECT payload FROM reading WHERE id=?", (article_id,)).fetchone()
            related = related_stories(article, self.articles(db))
        if article.get("starter"):
            reading = {"mode": "paper" if article.get("pdf") else "briefing", "blocks": [
                {"type": "p", "text": line} for line in article["details"]
            ]}
        elif row and not feeds.feed_preview((cached := json.loads(row["payload"]))["blocks"]):
            reading = cached
        else:
            hosts = SOURCES[article["source_id"]]["hosts"]
            reading = feeds.article_body(article, hosts, self.email)
            if not personal_download and reading["mode"] in ("full", "paper"):
                with self.connect() as db:
                    db.execute("INSERT OR REPLACE INTO reading VALUES (?, ?)", (article_id, json.dumps(reading)))
        pdf_source = reading.get("pdf") or article.get("pdf", "")
        card = article_card(article)
        return {
            **card, "url": article["url"], "mode": reading["mode"], "blocks": reading["blocks"],
            "summary": reading.get("summary") or card.get("summary", ""),
            "reason": reading.get("reason", ""), "doi": reading.get("doi", ""),
            "pdf": "/api/pdf/" + article_id if pdf_source else "", "pdfSource": pdf_source,
            "author": reading.get("author", ""), "license": reading.get("license", ""),
            "coverage": article.get("coverage", []), "related": [article_card(item) for item in related],
        }

    def pdf(self, article_id):
        with self.connect() as db:
            article = self.find_article(db, article_id)
            row = db.execute("SELECT payload FROM reading WHERE id=?", (article_id,)).fetchone()
        url = (article or {}).get("pdf") or (json.loads(row["payload"]).get("pdf") if row else "")
        if not url:
            return None
        try:
            body, _, _ = feeds.fetch(url, feeds.PAPER_HOSTS, feeds.MAX_PDF, "application/pdf")
            return body if body.startswith(b"%PDF-") else None
        except (OSError, ValueError):
            return None

    def print_story(self, article_id):
        with self.connect() as db:
            article = self.find_article(db, article_id)
        return self.complete_print_story(article)

    def complete_print_story(self, article):
        if article is None or article.get("starter") or article.get("locked") or article.get("kind") != "Article":
            return None
        hosts = SOURCES[article["source_id"]]["hosts"]
        reading = feeds.article_body(article, hosts, self.email, printable=True)
        if reading["mode"] != "full":
            return None
        return {**article_card(article), "url": article["url"], **reading}

    def newspaper(self):
        with self.newspaper_lock:
            instant = datetime.now(timezone.utc)
            day = edition_day(instant)
            with self.connect() as db:
                refresh = db.execute("SELECT value FROM meta WHERE key = 'refresh'").fetchone()
                disliked = frozenset(row["id"] for row in db.execute("SELECT id FROM feedback WHERE rating < 0"))
                key = (day, refresh["value"] if refresh else "", disliked)
                if self.newspaper_cache and self.newspaper_cache[0] == key:
                    return self.newspaper_cache[1]
                articles = [story for story in self.articles(db) if story["id"] not in disliked]
            stories = complete_stories(articles, instant, self.complete_print_story)
            pdf = compile_pdf(day, stories, research_for(day)["paper"])
            self.newspaper_cache = (key, pdf)
            return pdf


class RequestHandler(BaseHTTPRequestHandler):
    app = None

    def send(self, data, content_type, status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        policy = (
            "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' https://en.wikipedia.org; "
            "img-src 'self' https://phys.org https://*.phys.org https://scx2.b-cdn.net "
            "https://pensoft.net https://*.pensoft.net https://sciencedaily.com https://*.sciencedaily.com; "
            "frame-src 'self' blob: https://ourworldindata.org/grapher/; "
            "object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"
        )
        if self.path.partition("?")[0] == "/java-worker.js":
            policy = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'"
        self.send_header("Content-Security-Policy", policy)
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def json(self, data, status=200):
        self.send(json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

    def request_origin(self):
        host = self.headers.get("Host", "").lower()
        is_local = LOCAL_HOST.fullmatch(host)
        if self.app.origin:
            public_host = urlsplit(self.app.origin).netloc
            forwarded_host = self.headers.get("X-Forwarded-Host", "").lower().removesuffix(":443")
            if (host.removesuffix(":443") == public_host or
                    (is_local and forwarded_host == public_host and self.headers.get("X-Forwarded-Proto") == "https")):
                return self.app.origin
        return "http://" + host if is_local else ""

    def do_GET(self):
        if not self.request_origin():
            self.json({"error": "Use the local or configured address for SEVEN."}, 403)
            return
        path = urlsplit(self.path).path
        if path in STATIC_FILES:
            name, mime = STATIC_FILES[path]
            asset = ROOT / "web" / name
            if asset.is_file():
                self.send(asset.read_bytes(), mime)
                return
        if path == "/api/overview":
            self.json(self.app.overview())
            return
        if path == "/api/research":
            self.json(research_for(edition_day(datetime.now(timezone.utc))))
            return
        if path == "/edition.pdf":
            try:
                self.send(self.app.newspaper(), "application/pdf")
            except RuntimeError as error:
                self.json({"error": str(error)}, 503)
            return
        printable = re.fullmatch(r"/api/print-article/([a-f0-9]{24})", path)
        if printable:
            article = self.app.print_story(printable[1])
            if article:
                self.json(article)
                return
        matched = re.fullmatch(r"/api/(article|pdf)/([a-f0-9]{24})", path)
        if matched:
            if matched[1] == "article":
                article = self.app.read(matched[2])
                if article is not None:
                    self.json(article)
                    return
            else:
                pdf = self.app.pdf(matched[2])
                if pdf is not None:
                    self.send(pdf, "application/pdf")
                    return
        self.json({"error": "This page could not be found."}, 404)

    def do_POST(self):
        origin = self.headers.get("Origin")
        expected_origin = self.request_origin()
        if not expected_origin or (origin and origin != expected_origin):
            self.json({"error": "The request must come from this site."}, 403)
            return
        if self.headers.get_content_type() != "application/json":
            self.json({"error": "Send JSON for this action."}, 415)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError("Request size is invalid.")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("The request should be an object.")
            if self.path == "/api/topics":
                self.app.topic(body)
            elif self.path == "/api/feedback":
                self.app.set_feedback(body)
            elif self.path == "/api/library":
                self.app.set_library(body)
            elif self.path == "/api/refresh":
                self.app.start_refresh()
                self.json({"accepted": True}, 202)
                return
            else:
                self.json({"error": "This action could not be found."}, 404)
                return
        except (ValueError, OverflowError) as error:
            self.json({"error": str(error)}, 400)
            return
        self.json({"ok": True})


def run():
    data = Path(os.environ.get("SEVENNEWS_DATA", ROOT / ".data"))
    RequestHandler.app = SevenNews(data)
    host = os.environ.get("SEVENNEWS_HOST", "127.0.0.1")
    port = int(os.environ.get("SEVENNEWS_PORT", "8080"))
    server = ThreadingHTTPServer((host, port), RequestHandler)
    if os.environ.get("SEVENNEWS_REFRESH", "1") != "0":
        def background():
            while True:
                RequestHandler.app.start_refresh()
                time.sleep(1800)
        threading.Thread(target=background, daemon=True).start()
    print(f"SEVEN. is available at http://localhost:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
    finally:
        server.server_close()


if __name__ == "__main__":
    run()
