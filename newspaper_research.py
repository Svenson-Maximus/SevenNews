"""Fetch bibliographic picks for the current newspaper edition."""

import json
import time
from datetime import date, timedelta
from functools import lru_cache
from urllib.error import URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


FIELDS = (
    ("AI", ("0004-3702",)),
    ("Machine learning", ("0885-6125",)),
    ("Paleontology", ("2193-0074", "0094-8373")),
    ("Sociology", ("2330-6696",)),
)


def crossref(issns, day, days, order):
    filters = [f"issn:{issn}" for issn in issns]
    filters += [f"from-pub-date:{day - timedelta(days=days)}", f"until-pub-date:{day}", "type:journal-article"]
    query = urlencode({
        "filter": ",".join(filters), "rows": 8, "sort": order, "order": "desc",
        "select": "DOI,title,author,published,container-title,is-referenced-by-count",
    })
    request = Request("https://api.crossref.org/works?" + query, headers={
        "User-Agent": "SevenNews/1.0 (https://github.com/Svenson-Maximus/SevenNews)",
    })
    try:
        with urlopen(request, timeout=7) as response:
            return json.load(response)["message"]["items"]
    except (URLError, OSError, ValueError, KeyError):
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


@lru_cache(maxsize=3)
def research_for(day: date):
    index = day.toordinal()
    field, issns = FIELDS[index % len(FIELDS)]
    candidates = valid(crossref(issns, day, 365, "is-referenced-by-count"))
    ranked = [item for item in candidates if item.get("is-referenced-by-count", 0) > 0][:5]
    choices = ranked or candidates
    paper = citation(choices[(index // len(FIELDS)) % len(choices)], field) if choices else None
    if paper:
        paper["ranked"] = bool(ranked)
    time.sleep(1)
    philosophy = valid(crossref(("2330-4014", "1533-628X"), day, 365, "published"))
    recent = citation(philosophy[index % len(philosophy)], "Philosophy") if philosophy else None
    return {"paper": paper, "philosophy": recent}
