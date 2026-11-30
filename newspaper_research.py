"""Fetch bibliographic picks for the current newspaper edition."""

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from functools import lru_cache
from threading import Lock
from time import sleep
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree


EUROPE_PMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/"
PMC_OAI = "https://pmc.ncbi.nlm.nih.gov/api/oai/v1/mh/"
PMC_LOCK = Lock()
COMPUTING_JOURNALS = ("2376-5992", "0885-6125", "2196-1115", "0004-3702")
CC_BY = "https://creativecommons.org/licenses/by/4.0/"
USER_AGENT = "SevenNews/1.0 (https://github.com/Svenson-Maximus/SevenNews)"
COMPUTING_TITLE = re.compile(
    r"\b(?:learning|algorithm\w*|neural|comput\w*|benchmark\w*|artificial intelligence|"
    r"language models?|data mining|causal discovery|semantic|transformers?)\b", re.I,
)


def get(url, limit):
    with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=12) as response:
        body = response.read(limit + 1)
    if len(body) > limit:
        raise ValueError("Research response exceeded its size limit.")
    return body


def crossref(issns, day, days, order):
    filters = [f"issn:{issn}" for issn in issns]
    filters += [f"from-pub-date:{day - timedelta(days=days)}", f"until-pub-date:{day}", "type:journal-article"]
    query = urlencode({
        "filter": ",".join(filters), "rows": 20, "sort": order, "order": "desc",
        "select": "DOI,title,author,published,container-title,is-referenced-by-count",
    })
    try:
        return json.loads(get("https://api.crossref.org/works?" + query, 1_000_000))["message"]["items"]
    except (OSError, ValueError, KeyError):
        return []


def citation(item, field):
    names = [
        " ".join(part for part in (name.get("given"), name.get("family")) if part)
        for name in item.get("author", [])
    ]
    parts = item["published"]["date-parts"][0]
    detailed = "-".join([str(parts[0]), *[f"{part:02d}" for part in parts[1:]]])
    return {
        "title": item["title"][0], "field": field, "authors": ", ".join(filter(None, names[:3])),
        "journal": (item.get("container-title") or [""])[0], "date": detailed,
        "citations": item.get("is-referenced-by-count", 0),
        "url": "https://doi.org/" + quote(item["DOI"], safe="/"),
    }


def valid(items):
    return [
        row for row in items if row.get("title") and row.get("DOI")
        and row.get("published", {}).get("date-parts", [[]])[0]
        and not row["title"][0].lower().startswith(("retraction", "correction", "editorial", "erratum"))
    ]


def text_of(node):
    return " ".join("".join(node.itertext()).split())


def paper_sections(xml):
    root = ElementTree.fromstring(xml)
    for node in root.iter():
        node.tag = node.tag.rsplit("}", 1)[-1]
    if root.tag != "article":
        root = root.find(".//article")
        if root is None:
            return None
    doi = root.findtext("./front/article-meta/article-id[@pub-id-type='doi']", "")
    licenses = root.findall("./front/article-meta/permissions/license")
    license_pattern = re.compile(r"https?://creativecommons\.org/licenses/by/4\.0/?(?:\s|$)")
    permitted = any(license_pattern.search(text_of(node)) or any(
        license_pattern.fullmatch(value) for element in node.iter() for value in element.attrib.values()
    ) for node in licenses)
    if not doi or not permitted:
        return None
    abstract = [p for p in root.findall("./front/article-meta/abstract") if not p.get("abstract-type")]
    body = root.find("./body")
    if not abstract or body is None:
        return None
    conclusion = next((
        section for section in body.iter("sec")
        if re.match(r"^(?:(?:\d+\.)+\s*)?conclusions?\b",
                    (section.findtext("title", "") or section.get("sec-type", "")).strip(), re.I)
    ), None)
    if conclusion is None:
        return None
    abstract_text = [text_of(p) for p in abstract[0].iter("p") if text_of(p)]
    conclusion_text = [text_of(p) for p in conclusion.iter("p") if text_of(p)]
    if not abstract_text or not conclusion_text:
        return None
    return doi, abstract_text, conclusion_text


def open_candidates(day):
    journals = " OR ".join(f"ISSN:{issn}" for issn in COMPUTING_JOURNALS)
    query = urlencode({
        "query": f"({journals}) AND OPEN_ACCESS:Y AND FIRST_PDATE:[{day - timedelta(days=365)} TO {day}]",
        "format": "json", "sort": "CITED desc", "pageSize": 18,
    })
    for _ in range(2):
        try:
            results = json.loads(get(EUROPE_PMC + "search?" + query, 500_000))["resultList"]["result"]
        except (OSError, ValueError, KeyError):
            continue
        return [
            row for row in results
            if row.get("doi") and re.fullmatch(r"PMC\d+", row.get("pmcid", ""))
            and "research-article" in row.get("pubType", "")
            and COMPUTING_TITLE.search(row.get("title", ""))
            and not re.match(r"^(?:retraction|correction|editorial|erratum)\b", row.get("title", ""), re.I)
        ]
    return []


def citation_counts(rows):
    if not rows:
        return {}
    query = urlencode({
        "filter": ",".join(f"doi:{row['doi']}" for row in rows),
        "rows": len(rows), "select": "DOI,is-referenced-by-count",
    })
    try:
        items = json.loads(get("https://api.crossref.org/works?" + query, 500_000))["message"]["items"]
        return {item["DOI"].lower(): item.get("is-referenced-by-count", 0) for item in items}
    except (OSError, ValueError, KeyError):
        return {}


def paper_for(day):
    rows = open_candidates(day)
    counts = citation_counts(rows)

    def count(row):
        doi = row["doi"].lower()
        return counts.get(doi, row.get("citedByCount", 0))

    def read(row):
        parameters = urlencode({
            "verb": "GetRecord", "identifier": "oai:pubmedcentral.nih.gov:" + row["pmcid"][3:],
            "metadataPrefix": "pmc",
        })
        try:
            # PubMed Central requests must be serial and below three per second.
            with PMC_LOCK:
                raw = get(PMC_OAI + "?" + parameters, 4_000_000)
                sleep(0.35)
            parsed = paper_sections(raw)
        except (OSError, ValueError, ElementTree.ParseError):
            return None
        if not parsed or parsed[0].lower() != row["doi"].lower():
            return None
        doi, abstract, conclusion = parsed
        return {
            "title": row["title"], "field": "Computer science and machine learning",
            "authors": row.get("authorString", ""), "journal": row["journalTitle"], "date": row["firstPublicationDate"],
            "citations": count(row), "citationIndex": "Crossref" if doi.lower() in counts else "Europe PMC",
            "url": "https://doi.org/" + quote(doi, safe="/"), "license": CC_BY,
            "abstract": abstract, "conclusion": conclusion,
        }

    ranked = sorted((row for row in rows if count(row) > 0), key=count, reverse=True)[:6]
    if not ranked:
        return None
    offset = day.toordinal() % min(3, len(ranked))
    for row in ranked[offset:] + ranked[:offset]:
        paper = read(row)
        if paper:
            return paper
    return None


@lru_cache(maxsize=3)
def research_for(day: date):
    with ThreadPoolExecutor(max_workers=2) as pool:
        picks = pool.submit(paper_for, day)
        philosophy = valid(crossref(("2330-4014", "1533-628X"), day, 365, "published"))
        paper = picks.result()
    recent = citation(philosophy[day.toordinal() % len(philosophy)], "Philosophy") if philosophy else None
    return {"paper": paper, "philosophy": recent}
