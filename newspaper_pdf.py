"""Typeset an A4 edition with XeLaTeX."""

import re
import shutil
import subprocess
import unicodedata
from html import unescape
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote

from feeds import FOSSIL_IMAGE_HOSTS, clean_url, fetch
from newspaper_content import ROOT, WIKI_LICENSE, editorial_calendar, editorial_for, reading_features


TAGLINE = "A daily exploration of things worth knowing"
LABELS = {"Technology": "AI and computer science"}
TARGET_MIN_PAGES = 7
TARGET_MAX_PAGES = 13
TEX_CHARACTERS = str.maketrans({
    "\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "%": r"\%", "#": r"\#", "&": r"\&",
    "_": r"\_", "$": r"\$", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}",
    "\u00ad": None, "\u200b": None, "\ufeff": None, "\u2028": " ", "\u2029": " ",
})


def tex(value):
    text = unicodedata.normalize("NFC", unescape(str(value)))
    text = "".join(char for char in text if char in "\n\t" or unicodedata.category(char) not in {"Cc", "Cf"})
    return re.sub(r"\s+", " ", text).strip().translate(TEX_CHARACTERS)


def link(url, label):
    if not clean_url(url):
        return tex(label)
    # Encode braces and backslashes before handing the URL to hyperref.
    url = quote(url, safe=":/?&=#@+~.,_-%").replace("%", r"\%").replace("#", r"\#")
    return rf"\href{{{url}}}{{{tex(label)}}}"


def heading(label, title, byline):
    return rf"\story{{{tex(label)}}}{{{tex(title)}}}{{{byline}}}"


def paragraphs(values):
    return "\n\n".join(tex(value) for value in values)


def feature(label, entry, image="", credit=None):
    title, byline, source, *body = entry
    attribution = link(source, "Reading source")
    if credit:
        attribution = link(source, credit["label"]) + " · " + link(credit["license"], "CC BY-SA 4.0")
    return "\n".join((
        heading(label, title, tex(byline)),
        image,
        paragraphs(body),
        r"\par\source{" + attribution + "}",
    ))


def news(story, image):
    label = LABELS.get(story["category"], story["category"])
    date = story["date"].split("T")[0]
    byline = " · ".join(filter(None, (
        tex(story.get("author", "")), link(story["url"], story["source"]), rf"\mbox{{{tex(date)}}}",
    )))
    items = [heading(label, story["title"], byline), image]
    items.append(story_body(story["blocks"]))
    if story.get("license"):
        items.append(r"\source{" + link(story["license"], "CC BY 4.0") + "}")
    return "\n\n".join(items)


def story_body(blocks):
    items = []
    for block in blocks:
        text = block["text"]
        kind = block["type"]
        if kind in {"h2", "h3"}:
            items.append(r"\subhead{" + tex(text) + "}")
        elif kind == "bullet":
            items.append(r"\textbullet\ " + tex(text))
        elif kind == "code":
            items.append("\n".join(
                r"{\ttfamily\footnotesize " + tex(line) + r"\par}"
                for line in text.splitlines() if line.strip()
            ))
        else:
            items.append(tex(text))
    return "\n\n".join(items)


def reading_feature(reading):
    byline = link(reading["url"], "Wikipedia contributors")
    return "\n".join((
        heading(reading["category"], reading["title"], byline),
        story_body(reading["blocks"]),
        r"\par\source{Selected text, formatted for print · " + link(WIKI_LICENSE, "CC BY-SA 4.0") + "}",
    ))


def paper_feature(paper):
    metadata = tex(f"{paper['authors']} · {paper['journal']}") + rf" · \mbox{{{tex(paper['date'])}}}"
    citation = f"{paper['citations']} {paper['citationIndex']} citations at selection"
    return "\n".join((
        heading("Research paper of the day", paper["title"], metadata),
        r"\source{" + tex(citation) + "}",
        r"\subhead{Abstract}",
        paragraphs(paper["abstract"]),
        r"\par\subhead{Conclusion}",
        paragraphs(paper["conclusion"]),
        r"\par\source{" + link(paper["url"], "Original full paper") + " · "
        + link(paper["license"], "CC BY 4.0") + r" · Extracted author text}",
    ))


def image_for(story, work):
    url = story.get("image")
    if not url:
        return ""
    credit = link(story["url"], f"{story['source']} · Image credit at source")
    try:
        data, mime, _ = fetch(url, FOSSIL_IMAGE_HOSTS, 2_000_000, "image/jpeg, image/png")
    except (OSError, ValueError):
        return ""
    if mime == "image/jpeg" and data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"):
        filename = "news-image.jpg"
    elif mime == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n") and b"IEND" in data[-12:]:
        filename = "news-image.png"
    else:
        return ""
    (work / filename).write_bytes(data)
    return rf"\featureimage{{{filename}}}{{{credit}}}"


def document(day, stories, paper, work, extra_reading=()):
    editorial = editorial_for(day)
    background = editorial_calendar()["background"]

    def section(category):
        articles = stories.get(category) or []
        if articles:
            return "\n".join(news(story, image_for(story, work)) for story in articles)
        if category in background:
            return feature(LABELS.get(category, category) + " · Background", background[category])
        return ""

    def sheet(title, *pieces, page=False):
        start = r"\clearpage" if page else r"\Needspace{140pt}\par\addvspace{11pt}"
        return "\n".join((start, r"\sectiontitle{" + tex(title) + "}",
                          r"\begin{newspapercolumns}", *pieces, r"\end{newspapercolumns}"))

    date = day.strftime("%A, %d %B %Y").replace(", 0", ", ")
    wisdom = editorial["wisdom"]
    attribution = link(wisdom["source"], f"SEVEN. reflection inspired by {wisdom['author']}, {wisdom['work']}")
    fossil_image = ""
    if editorial["fossilImage"]:
        fossil_credit = link(
            "https://commons.wikimedia.org/wiki/File:Berlin_Archaeopteryx_-_detail_of_skull.jpg",
            "Emily Willoughby, Wikimedia Commons",
        )
        fossil_license = link("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0")
        fossil_image = r"\featureimage{archaeopteryx.jpg}{" + fossil_credit + " · " + fossil_license + "}"
    front = "\n".join((
        r"\begin{document}",
        r"\thispagestyle{front}",
        r"\markboth{Front page}{Front page}",
        r"\begin{center}",
        r"\raisebox{0.12em}{\includegraphics[width=17mm]{sven-mark.png}}\hspace{3mm}"
        + r"{\fontsize{52}{55}\selectfont\bfseries\sevenwordmark}\par",
        r"{\large\itshape " + tex(TAGLINE) + r"}\par",
        r"{\small\sffamily\issuedate}",
        r"\end{center}",
        r"\hrule\vspace{7pt}",
        r"\category{Daily wisdom}",
        r"{\large\itshape " + tex(wisdom["text"]) + r"\par}",
        r"\source{" + attribution + "}",
        r"\vspace{5pt}\hrule",
        r"\begin{newspapercolumns}",
        feature("Book of the day", editorial["book"], credit=editorial.get("bookCredit")),
        feature("Philosophy", editorial["philosophy"]),
        r"\end{newspapercolumns}",
    ))
    parts = [
        r"\newcommand{\issuedate}{" + tex(date) + "}",
        (ROOT / "newspaper.tex").read_text(encoding="utf-8"),
        front,
        sheet("Switzerland and the world", section("Switzerland"), section("World")),
        sheet("Science and technology", section("Technology"), section("Science")),
        sheet("History", section("History"), page=bool(stories.get("History"))),
        sheet("Paleontology and general knowledge", section("Paleontology"),
              feature("Fossil feature", editorial["fossil"], fossil_image),
              feature("General knowledge", editorial["knowledge"])),
    ]
    for reading in extra_reading:
        parts.append(sheet(reading["category"], reading_feature(reading)))
    if paper:
        parts.append(sheet("Research", paper_feature(paper)))
    parts.append(r"\end{document}")
    return "\n".join(parts)


def typeset(engine, work, text):
    (work / "edition.tex").write_text(text, encoding="utf-8")
    try:
        result = subprocess.run(
            [engine, "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "edition.tex"],
            cwd=work, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=50,
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("The newspaper took too long to typeset.") from error
    pdf = work / "edition.pdf"
    if result.returncode or not pdf.is_file():
        reason = next((line for line in result.stdout.splitlines() if line.startswith("!")), "See XeLaTeX output.")
        raise RuntimeError("XeLaTeX could not typeset the newspaper. " + reason)
    count = re.search(r"Output written on edition\.pdf \((\d+) pages?\b", result.stdout)
    return pdf.read_bytes(), int(count[1]) if count else None


def compile_pdf(day, stories, paper):
    engine = shutil.which("xelatex")
    if not engine:
        raise RuntimeError("XeLaTeX is required to generate the newspaper. Use the SevenNews Docker image or install XeLaTeX.")
    with TemporaryDirectory(prefix="seven-newspaper-") as directory:
        work = Path(directory)
        for asset in ("sven-mark.png", "archaeopteryx.jpg"):
            shutil.copyfile(ROOT / "web" / asset, work / asset)
        pdf, pages = typeset(engine, work, document(day, stories, paper, work))
        while pages and pages > TARGET_MAX_PAGES:
            optional = [category for category, entries in stories.items() if len(entries) > 1]
            if not optional:
                break
            category = max(optional, key=lambda group: sum(len(block["text"].split()) for block in stories[group][-1]["blocks"]))
            stories = {**stories, category: stories[category][:-1]}
            pdf, pages = typeset(engine, work, document(day, stories, paper, work))
        if pages and pages < TARGET_MIN_PAGES:
            # Leave room for smaller columns and section headings on an edition with fewer stories.
            extra = reading_features(day, (TARGET_MIN_PAGES + 1 - pages) * 780)
            if extra:
                pdf, _ = typeset(engine, work, document(day, stories, paper, work, extra))
        return pdf
