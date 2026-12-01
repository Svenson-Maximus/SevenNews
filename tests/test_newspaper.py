import shutil
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from newspaper_content import book_catalog, book_of_day, complete_stories, editorial_for
from newspaper_pdf import compile_pdf, document, tex
from newspaper_research import paper_sections


class NewspaperTest(unittest.TestCase):
    instant = datetime(2026, 11, 30, 12, tzinfo=timezone.utc)

    def test_book_rotation_covers_two_years_and_includes_newer_titles(self):
        start, books = book_catalog()
        picks = [book_of_day(start + timedelta(days=index)) for index in range(731)]
        self.assertGreaterEqual(len(books), 731)
        self.assertEqual(len({book["id"] for book in picks}), 731)
        self.assertEqual(len({book["title"].casefold() for book in picks}), 731)
        self.assertTrue(any(book.get("year", 0) >= start.year - 1 for book in picks[:14]))
        for day in (start, start + timedelta(days=1)):
            editor = editorial_for(day)
            self.assertIn("oldid=", editor["book"][2])
            self.assertTrue(editor["book"][3].strip())
            self.assertEqual(editor["bookCredit"]["label"], "Wikipedia contributors")

    def test_daily_wisdom_and_complete_articles_reach_tex(self):
        body = [{"type": "p", "text": ("A historical account has evidence from multiple independent collections. " * 9).strip()}
                for _ in range(26)]
        body.append({"type": "p", "text": "The final paragraph is present in the printed article."})
        eligible = {
            "category": "History", "kind": "Article", "date": self.instant.isoformat(), "title": "The complete archive",
            "source": "Test Press", "url": "https://example.org/archives#primary", "mode": "full", "blocks": body,
        }
        stories = complete_stories([
            {**eligible, "title": "A restricted report", "locked": True},
            {**eligible, "title": "A partial report", "mode": "preview"},
            eligible,
        ], self.instant, lambda story: story)
        self.assertEqual(stories["History"], [eligible])
        with TemporaryDirectory() as directory:
            sheet = document(self.instant.date(), stories, None, Path(directory))
        wisdom = editorial_for(self.instant.date())["wisdom"]
        self.assertIn(tex(wisdom["author"]), sheet)
        self.assertIn(tex(wisdom["work"]), sheet)
        self.assertIn(r"\begin{multicols}{3}", sheet)
        self.assertIn(r"\documentclass[10pt,a4paper]{article}", sheet)
        self.assertIn(r"\markboth{Front page}{Front page}", sheet)
        self.assertIn(r"\fancyhead[C]{\footnotesize\sffamily\bfseries\rightmark}", sheet)
        self.assertIn(body[-1]["text"], sheet)
        self.assertNotIn("A partial report", sheet)
        self.assertNotIn("A restricted report", sheet)
        self.assertEqual(tex(r"\input{file} & #2"), r"\textbackslash{}input\{file\} \& \#2")

    def test_jats_preserves_conclusion_and_requires_a_reuse_license(self):
        article = b"""<oai xmlns="https://example.org/oai">
        <article xmlns="https://example.org/jats" xmlns:xlink="http://www.w3.org/1999/xlink">
          <front><article-meta><article-id pub-id-type="doi">10.1234/example</article-id>
          <permissions><license xlink:href="https://creativecommons.org/licenses/by/4.0/"/></permissions>
          <abstract><p>The study compared <italic>two</italic> methods.</p></abstract>
          </article-meta></front>
          <body><sec><title>Results</title><p>The reported results.</p></sec>
          <sec><title>Conclusions and future work</title><p>The first conclusion.</p>
          <p>The authors' final conclusion.</p></sec></body>
        </article></oai>"""
        self.assertEqual(paper_sections(article), (
            "10.1234/example", ["The study compared two methods."],
            ["The first conclusion.", "The authors' final conclusion."],
        ))
        self.assertIsNone(paper_sections(article.replace(b"/by/4.0/", b"/by-nc/4.0/")))
        self.assertIsNone(paper_sections(article.replace(b"Conclusions and future work", b"Discussion")))

    @unittest.skipUnless(shutil.which("xelatex"), "XeLaTeX is available in Docker and the Pages build.")
    def test_xelatex_compiles_a_newspaper_with_a_paper(self):
        paper = {
            "title": r"Measuring accuracy at 10% with A&B", "authors": "Jo Müller", "journal": "Computing Journal",
            "date": "2026-01-02", "citations": 42, "citationIndex": "Crossref", "url": "https://doi.org/10.1234/example",
            "license": "https://creativecommons.org/licenses/by/4.0/",
            "abstract": ["This is the abstract."], "conclusion": ["This is the authors' conclusion."],
        }
        with patch("newspaper_pdf.reading_features", return_value=[]):
            pdf = compile_pdf(date(2026, 11, 28), {}, paper)
        self.assertTrue(pdf.startswith(b"%PDF-"))
        self.assertTrue(pdf.rstrip().endswith(b"%%EOF"))

    def test_short_issue_adds_the_daily_reading(self):
        readings = [{"category": "Daily history", "title": "The printing press",
                     "url": "https://en.wikipedia.org/wiki/Printing_press",
                     "blocks": [{"type": "p", "text": "The feature carries its opening paragraph."}]}]
        with (patch("newspaper_pdf.shutil.which", return_value="xelatex"),
              patch("newspaper_pdf.reading_features", return_value=readings) as fetch,
              patch("newspaper_pdf.typeset", side_effect=[(b"short", 3), (b"expanded", 8)]) as render):
            self.assertEqual(compile_pdf(self.instant.date(), {}, None), b"expanded")
            fetch.assert_called_once()
            expanded = render.call_args.args[2]
            self.assertIn("The feature carries its opening paragraph.", expanded)
            self.assertIn("CC BY-SA 4.0", expanded)

    def test_long_issue_drops_the_optional_story_as_a_whole(self):
        primary = {
            "category": "World", "date": self.instant.isoformat(), "title": "Lead world story",
            "source": "Test Press", "url": "https://example.org/lead",
            "blocks": [{"type": "p", "text": "The last line of the complete lead story."}],
        }
        optional = {**primary, "title": "Optional second story", "url": "https://example.org/extra"}
        with (patch("newspaper_pdf.shutil.which", return_value="xelatex"),
              patch("newspaper_pdf.typeset", side_effect=[(b"long", 14), (b"fits", 11)]) as render):
            self.assertEqual(compile_pdf(self.instant.date(), {"World": [primary, optional]}, None), b"fits")
            revised = render.call_args.args[2]
            self.assertIn("The last line of the complete lead story.", revised)
            self.assertNotIn("Optional second story", revised)
