import json
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from html import escape
from pathlib import Path
from threading import Thread
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from build_pages import add_public_readings, public_edition
from feeds import allowed_url, article_body, parse_feed
from sevennews import RequestHandler, SevenNews, ThreadingHTTPServer, build_briefing, configured_origin


def atom_fixture():
    words = ("A software engineer explains the implementation, profiling results and trade-offs "
             "while comparing the new compiler with the existing implementation. ") * 9
    body = ('<article><p>' + words + '</p><div class="ad-container"><p>AD_SENTINEL</p></div>'
            '<pre>for line in stream:\n    print(line)</pre><script>TRACKING_SENTINEL</script></article>')
    return (
        '<feed xmlns="http://www.w3.org/2005/Atom">'
        '<entry><title>Compiler design for the next generation</title>'
        '<link href="https://www.heise.de/news/compiler.html?utm_source=debug"/>'
        '<updated>' + date.today().isoformat() + 'T08:00:00Z</updated>'
        '<summary>Research about software compilers</summary><category term="Informatik"/>'
        '<content type="html">' + escape(body) + '</content></entry>'
        '<entry><title>heise+ | Restricted report</title><link href="https://www.heise.de/news/restricted.html"/>'
        '<content type="html">' + escape(body) + '</content></entry>'
        '<entry><title>Anzeige: Paid placement</title><link href="https://www.heise.de/news/ad.html"/></entry>'
        '<entry><title>URL outside the publisher</title><link href="https://localhost/private"/></entry>'
        '</feed>'
    ).encode()


class SevenNewsTest(unittest.TestCase):
    def setUp(self):
        local_data = Path(".data")
        local_data.mkdir(exist_ok=True)
        directory = tempfile.TemporaryDirectory(dir=local_data)
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        self.app = SevenNews(self.path)
        handler = type("TestHandler", (RequestHandler,), {"app": self.app})
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        thread = Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.base = f"http://127.0.0.1:{self.server.server_port}"

    def api(self, route, data=None, headers=None):
        options = {"headers": dict(headers or {})}
        if data is not None:
            options["data"] = json.dumps(data).encode()
            options["headers"]["Content-Type"] = "application/json"
        with urlopen(Request(self.base + route, **options), timeout=8) as response:
            return json.load(response)

    def refresh_fixture(self):
        fixture = atom_fixture()

        def fetch(url, *args):
            if "heise-Rubrik-IT" in url:
                return fixture, "application/atom+xml", "utf-8"
            return b"<rss><channel></channel></rss>", "application/rss+xml", "utf-8"

        with patch("feeds.fetch", side_effect=fetch):
            self.assertTrue(self.app.refresh_lock.acquire(blocking=False))
            self.app.refresh()
        return self.api("/api/overview")

    def test_topic_priority_ranks_and_persists(self):
        live = self.refresh_fixture()
        compiler = next(story for story in live["articles"] if story["title"].startswith("Compiler"))
        self.assertEqual(compiler["topics"], [2])
        self.api("/api/topics", {"action": "add", "name": "Compilers", "keywords": "Compiler, Übersetzer", "boost": 1})
        added = next(topic for topic in self.api("/api/overview")["topics"] if topic["name"] == "Compilers")
        self.assertEqual(added["count"], 1)
        self.api("/api/topics", {**added, "action": "update", "boost": 3})
        updated = self.api("/api/overview")
        self.assertGreater(next(story for story in updated["articles"] if story["id"] == compiler["id"])["score"], compiler["score"])
        restored = SevenNews(self.path).overview()
        self.assertEqual(next(topic for topic in restored["topics"] if topic["id"] == added["id"])["boost"], 3)
        with self.assertRaises(HTTPError) as error:
            self.api("/api/topics", {"action": "add", "name": " COMPILERS ", "boost": 2})
        self.assertEqual(error.exception.code, 400)
        self.api("/api/topics", {"action": "delete", "id": added["id"]})
        self.assertFalse(any(topic["id"] == added["id"] for topic in self.api("/api/overview")["topics"]))

    def test_feed_refresh_and_article_reader(self):
        live = self.refresh_fixture()
        self.assertEqual(live["liveCount"], 2)
        compiler = next(story for story in live["articles"] if story["title"].startswith("Compiler"))
        self.api("/api/feedback", {"id": compiler["id"], "saved": True, "rating": 1})
        updated = next(story for story in self.api("/api/overview")["articles"] if story["id"] == compiler["id"])
        self.assertTrue(updated["saved"])
        self.assertEqual(updated["rating"], 1)
        full_story = self.api("/api/article/" + compiler["id"])
        self.assertEqual(full_story["mode"], "full")
        self.assertNotIn("utm_", full_story["url"])
        self.assertNotIn("SENTINEL", str(full_story["blocks"]))
        self.assertIn({"type": "code", "text": "for line in stream:\n    print(line)"}, full_story["blocks"])
        restricted = next(story for story in live["articles"] if story["title"].startswith("heise+"))
        respective_story = self.api("/api/article/" + restricted["id"])
        self.assertEqual(respective_story["mode"], "restricted")
        self.assertEqual(respective_story["blocks"], [])
        self.assertEqual(respective_story["summary"], "")
        self.assertFalse(allowed_url("https://www.heise.de.attacker.example/news", ("heise.de",)))

    def test_science_daily_reads_only_story_body_on_demand(self):
        release = "https://www.sciencedaily.com/releases/2026/12/example.htm"
        feed = (
            '<rss><channel><item><title>A new fossil study</title>'
            f'<link>{release}</link><description>Summary from the feed.</description></item></channel></rss>'
        ).encode()
        paragraph = ("The researchers compared fossil evidence from several sites and examined how the findings "
                     "fit established observations about species in the same period. " * 7).strip()
        body = (
            '<article><div id="story_text"><p>' + paragraph + '</p>'
            '<p>The final paragraph belongs inside the story.</p></div>'
            '<p>RECOMMENDATION_SENTINEL is outside the story text.</p></article>'
        ).encode()
        downloads = []

        def fetch(url, *args):
            if url == release:
                downloads.append(url)
                return body, "text/html", "utf-8"
            if url == "https://www.sciencedaily.com/rss/top/science.xml":
                return feed, "application/rss+xml", "utf-8"
            return b"<rss><channel></channel></rss>", "application/rss+xml", "utf-8"

        with patch("feeds.fetch", side_effect=fetch):
            self.assertTrue(self.app.refresh_lock.acquire(blocking=False))
            self.app.refresh()
            selected = next(story for story in self.api("/api/overview")["articles"] if story["title"] == "A new fossil study")
            endpoint = "/api/article/" + selected["id"]
            for article in (self.api(endpoint), self.api(endpoint)):
                self.assertEqual(article["mode"], "full")
                self.assertEqual([block["text"] for block in article["blocks"]],
                                 [paragraph, "The final paragraph belongs inside the story."])
        self.assertEqual(downloads, [release, release])
        with self.app.connect() as db:
            self.assertIsNone(db.execute("SELECT payload FROM reading WHERE id=?", (selected["id"],)).fetchone())

    def test_starter_edition_and_library_link(self):
        home = urlopen(self.base, timeout=8).read()
        self.assertIn(b"<title>SEVEN.</title>", home)
        self.assertIn(b"A daily exploration of things worth knowing", home)
        state = self.api("/api/overview")
        self.assertEqual([topic["name"] for topic in state["topics"]], ["AI", "Computer science", "Paleontology"])
        vote = next(story for story in state["articles"] if story.get("vote"))
        self.assertEqual(len(self.api("/api/article/" + vote["id"])["coverage"]), 3)
        paper = next(story for story in state["articles"] if story["source"] == "arXiv")
        pdf_path = self.api("/api/article/" + paper["id"])["pdf"]
        self.assertEqual(pdf_path, "/api/pdf/" + paper["id"])
        with patch("feeds.fetch", return_value=(b"%PDF-1.7 test data", "application/pdf", None)):
            with urlopen(self.base + pdf_path, timeout=8) as response:
                self.assertEqual(response.headers.get_content_type(), "application/pdf")
                self.assertTrue(response.read().startswith(b"%PDF-"))
        self.api("/api/library", {"url": "https://library.ethz.ch/en/"})
        self.assertEqual(self.api("/api/overview")["library"], "https://library.ethz.ch/en/")

    def test_java_compiler_assets_and_worker_policy(self):
        with urlopen(self.base, timeout=8) as home:
            self.assertIn(b'href="#java"', home.read())
            self.assertNotIn("'unsafe-eval'", home.headers["Content-Security-Policy"])
        with urlopen(self.base + "/java-worker.js", timeout=8) as worker:
            self.assertIn("'unsafe-eval'", worker.headers["Content-Security-Policy"])
            self.assertIn(b"compiler.wasm-runtime.js", worker.read())
        with urlopen(self.base + "/compiler.wasm", timeout=8) as compiler:
            self.assertEqual(compiler.headers.get_content_type(), "application/wasm")
            self.assertEqual(compiler.read(4), b"\x00asm")

    def test_recent_low_volume_source_survives_a_busy_feed(self):
        instant = datetime.now(timezone.utc)
        recent = instant.isoformat()
        sparse_date = (instant - timedelta(days=8)).isoformat()
        old_date = (instant - timedelta(days=20)).isoformat()
        entries = [(str(i), recent, json.dumps({"id": str(i)})) for i in range(901)]
        entries += [(id, published, json.dumps({"id": id}))
                    for id, published in (("journal", sparse_date), ("older", old_date))]
        with self.app.connect() as db:
            db.executemany("INSERT INTO article VALUES (?, ?, ?)", entries)
            ids = {story["id"] for story in self.app.articles(db)}
        self.assertIn("journal", ids)
        self.assertNotIn("older", ids)

    def test_private_proxy_uses_the_configured_https_origin(self):
        host = "sevennews.example.ts.net"
        origin = "https://" + host
        with self.assertRaises(HTTPError) as error:
            self.api("/api/overview", headers={"Host": host})
        self.assertEqual(error.exception.code, 403)
        self.app.origin = configured_origin(origin + "/")
        self.assertEqual(len(self.api("/api/overview", headers={"Host": host})["topics"]), 3)
        payload = {"url": "https://library.ethz.ch/en/"}
        self.api("/api/library", payload, {"Host": host, "Origin": origin})
        self.api("/api/library", payload, {
            "X-Forwarded-Host": host, "X-Forwarded-Proto": "https", "Origin": origin,
        })
        with self.assertRaises(HTTPError) as error:
            self.api("/api/library", payload, {"Host": host, "Origin": "https://example.org"})
        self.assertEqual(error.exception.code, 403)
        with self.assertRaises(HTTPError) as error:
            self.api("/api/library", payload, {
                "X-Forwarded-Host": "another.example.ts.net", "X-Forwarded-Proto": "https", "Origin": origin,
            })
        self.assertEqual(error.exception.code, 403)


class DailyBriefingTest(unittest.TestCase):
    instant = datetime(2026, 11, 30, 12, tzinfo=timezone.utc)

    def story(self, index, category="Technology", hours_ago=1):
        return {
            "id": str(index),
            "title": f"Story {index}",
            "source": f"Source {index % 4}",
            "date": (self.instant - timedelta(hours=hours_ago)).isoformat(),
            "category": category,
            "topics": [],
        }

    def test_42_distinct_fresh_stories_with_space_for_each_section(self):
        cards = [self.story(i) for i in range(55)]
        cards += [self.story(i, "Switzerland") for i in range(55, 70)]
        cards += [self.story(i, "World") for i in range(70, 85)]
        cards += [self.story(i, "Science") for i in range(85, 100)]
        cards.append({**cards[0], "id": "duplicate", "source": "Syndicator", "title": "Story 0!"})
        briefing = build_briefing(cards, self.instant)
        sections = briefing["sections"]
        self.assertEqual([len(group) for group in sections.values()], [9, 11, 8, 14])
        self.assertEqual(briefing["freshCount"], 42)
        self.assertEqual(briefing["availableFresh"], 100)
        selected = set().union(*sections.values())
        self.assertEqual(len(selected), 42)
        self.assertEqual(len(briefing["extra"]), 58)
        self.assertTrue(selected.isdisjoint(briefing["extra"]))
        self.assertNotIn("duplicate", briefing["extra"])
        self.assertEqual(briefing["earlier"], [])

    def test_quiet_days_fill_with_labeled_recent_stories(self):
        cards = [self.story(i) for i in range(18)]
        cards += [self.story(i, "Science", hours_ago=48) for i in range(18, 55)]
        cards.append(self.story(55, "History", hours_ago=300))
        briefing = build_briefing(cards, self.instant)
        self.assertEqual(briefing["freshCount"], 18)
        self.assertEqual(len(briefing["earlier"]), 24)
        self.assertNotIn("55", briefing["earlier"])
        self.assertEqual(briefing["extra"], [])

    def test_public_edition_exports_only_public_story_fields(self):
        source = {"id": "heise-it", "name": "heise online IT", "category": "Technology", "language": "de"}
        article = {
            **self.story(1), "kind": "Article", "url": "https://www.heise.de/news/example.html",
            "summary": "Licensed feed excerpt.", "locked": False, "tags": [],
            "feed_blocks": [{"type": "p", "text": "Private reader body"}],
            "saved": True, "rating": 1,
        }
        other = {**source, "id": "other", "name": "Other"}
        with patch("build_pages.research_for", return_value={}):
            edition = public_edition([(source, [article], ""), (other, [{**article, "id": "2"}], "")], self.instant)
        published, headline = edition["articles"]
        self.assertEqual(published["summary"], "Licensed feed excerpt.")
        self.assertEqual(headline["summary"], "")
        self.assertNotIn("feed_blocks", published)
        self.assertNotIn("saved", published)
        self.assertNotIn("rating", published)
        self.assertTrue(edition["editorial"]["wisdom"]["author"])

    def test_climate_news_preserves_region_and_uses_a_longer_public_window(self):
        source = {"id": "srf-ch", "name": "SRF Schweiz", "category": "Switzerland", "language": "de"}
        article = {**self.story(1, "Switzerland", hours_ago=240), "kind": "Article",
                   "url": "https://www.srf.ch/news/example", "locked": False, "summary": "", "tags": []}
        glacier = {**article, "title": "Die Schweizer Gletscher schrumpfen"}
        ordinary = {**article, "id": "2", "title": "Resultate der Gemeindewahlen"}
        discovery = {**article, "id": "4", "title": "Gletschermumie auf Urner Gletscher entdeckt"}
        global_source = {"id": "carbon-brief", "name": "Carbon Brief", "category": "Climate", "language": "en"}
        worldwide = {**article, "id": "3", "title": "Flood risk in coastal cities", "category": "Climate"}
        with patch("build_pages.research_for", return_value={}):
            edition = public_edition([(source, [glacier, ordinary, discovery], ""), (global_source, [worldwide], "")],
                                     self.instant)
        regions = {story["id"]: story["climateRegion"] for story in edition["articles"]}
        self.assertEqual(regions, {"1": "switzerland", "3": "global"})

    def test_public_edition_includes_credited_science_daily_release_summaries(self):
        source = {"id": "science-daily", "name": "ScienceDaily", "category": "Science", "language": "en"}
        article = {
            **self.story(1, "Science"), "kind": "Article",
            "url": "https://www.sciencedaily.com/releases/2026/11/example.htm",
            "summary": "Original feed summary about a new study.", "locked": False, "tags": [],
            "feed_blocks": [{"type": "p", "text": "Personal article body"}],
        }
        outside = {**article, "id": "2", "url": "https://www.sciencedaily.com/news/example.htm"}
        with patch("build_pages.research_for", return_value={}):
            stories = public_edition([(source, [article, outside], "")], self.instant)["articles"]
        published, other = stories
        self.assertEqual(published["summary"], article["summary"])
        self.assertEqual(published["url"], article["url"])
        self.assertEqual(published["sourceCredit"], "Science Daily")
        self.assertTrue(published["directSource"])
        self.assertNotIn("feed_blocks", published)
        self.assertEqual(other["summary"], "")

    def test_science_daily_feed_body_is_not_a_summary(self):
        source = {"id": "science-daily", "name": "ScienceDaily", "category": "Science", "language": "en",
                  "hosts": ["sciencedaily.com"], "url": "https://www.sciencedaily.com/rss/top/science.xml"}
        rss = b'''<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item>
          <title>A new fossil study</title><link>https://www.sciencedaily.com/releases/2026/12/example.htm</link>
          <content:encoded><![CDATA[<p>This is the story body rather than a supplied summary.</p>]]></content:encoded>
        </item></channel></rss>'''
        article, = parse_feed(rss, source)
        self.assertEqual(article["summary"], "")
        self.assertEqual(article["feed_blocks"], [])

    def test_public_arxiv_reading_uses_the_official_pdf_and_entire_abstract(self):
        source = {"id": "arxiv", "name": "arXiv", "category": "Technology", "language": "en",
                  "hosts": ["arxiv.org"], "url": "https://rss.arxiv.org/rss/cs.AI", "kind": "Preprint"}
        abstract = "A description of the paper's methods and results. " * 22 + "End of the abstract."
        rss = f'''<rss><channel><item><title>A new paper</title>
          <link>https://arxiv.org/abs/2612.00001v2</link><pubDate>{self.instant.isoformat()}</pubDate>
          <description>arXiv:2612.00001v2 Announce Type: new Abstract: {escape(abstract)}</description>
        </item></channel></rss>'''.encode()
        article, = parse_feed(rss, source)
        with patch("build_pages.research_for", return_value={}):
            story, = public_edition([(source, [article], "")], self.instant)["articles"]
        self.assertEqual(story["summary"], abstract)
        self.assertEqual(story["pdf"], "https://arxiv.org/pdf/2612.00001v2")

    def test_public_fossil_pdf_requires_the_publishers_open_license(self):
        source = {"id": "fossil-record", "name": "Fossil Record", "category": "Paleontology", "language": "en"}
        article = {**self.story(1, "Paleontology"), "id": "a" * 24, "source_id": source["id"], "source": source["name"],
                   "url": "https://fr.pensoft.net/article/123/", "kind": "Journal article",
                   "locked": False, "summary": "", "tags": []}
        results = [(source, [article], "")]
        publisher_pdf = article["url"] + "download/pdf/"
        page = (f'<meta name="citation_pdf_url" content="{publisher_pdf}">'
                '<meta name="citation_abstract" content="A new fossil.">'
                '<meta name="author" content="A. Researcher">')
        pdf = b"%PDF-1.6 test"
        for license_url, expected in (("http://creativecommons.org/licenses/by/4.0/", True),
                                      ("https://example.com/rights", False)):
            html = f'{page}<meta name="dc.rights" content="{license_url}">'.encode()
            with patch("build_pages.research_for", return_value={}), \
                    patch("feeds.fetch", return_value=(html, "text/html", "utf-8")), \
                    patch("build_pages.fetch", return_value=(pdf, "application/pdf", None)) as download:
                edition = public_edition(results, self.instant)
                _, papers = add_public_readings(results, edition, self.instant)
            story, = edition["articles"]
            if expected:
                self.assertEqual(story["summary"], "A new fossil.")
                self.assertEqual(story["pdfSource"], publisher_pdf)
                self.assertEqual(papers[story["pdf"]], pdf)
            else:
                self.assertNotIn("pdf", story)
                self.assertEqual(papers, {})
                download.assert_not_called()

    def test_rss_continuation_fetches_the_full_article(self):
        article = {"kind": "Article", "url": "https://arstechnica.com/example/",
                   "feed_blocks": [{"type": "p", "text": "Short RSS excerpt."},
                                   {"type": "p", "text": "Read full article"}]}
        body = "The publisher article includes a complete account. " * 18
        page = f"<article><p>{body}</p><p>The last paragraph belongs to the article.</p></article>".encode()
        with patch("feeds.fetch", return_value=(page, "text/html", "utf-8")):
            reading = article_body(article, ("arstechnica.com",), "")
        self.assertEqual(reading["mode"], "full")
        self.assertEqual(reading["blocks"][-1]["text"], "The last paragraph belongs to the article.")


if __name__ == "__main__":
    unittest.main()
