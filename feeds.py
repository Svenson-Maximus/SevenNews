"""Fetch and normalize feeds and extract readable blocks from article HTML."""

import hashlib
import html
import ipaddress
import json
import re
import socket
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


MAX_FEED = 5_000_000
MAX_ARTICLE = 2_500_000
MAX_PDF = 18_000_000
SCIENCE_DAILY_SOURCES = frozenset({"science-daily", "science-daily-paleo"})
FOSSIL_IMAGE_HOSTS = ("phys.org", "scx2.b-cdn.net", "pensoft.net", "sciencedaily.com")
PUBLICATION_HOSTS = (
    "admin.ch", "arxiv.org", "heise.de", "srf.ch", "aljazeera.com",
    "nhm.ac.uk", "quantamagazine.org", "nationalmuseum.ch", "pensoft.net",
)
PAPER_HOSTS = (
    "arxiv.org", "pensoft.net", "biorxiv.org", "europepmc.org", "nih.gov",
    "zenodo.org", "plos.org", "nature.com", "cambridge.org",
)
TRACKING = {"fbclid", "gclid", "mc_cid", "mc_eid", "cmpid"}
IGNORE = re.compile(
    r"(?:^|[\s_-])(?:ads?|advert(?:ising|isement)?|adslot|sponsor(?:ed)?|"
    r"cookie|consent|newsletter|related|recommendations?|share|social|"
    r"paywall|comments?|teaser|outbrain|taboola)(?:$|[\s_-])", re.I
)
ACCESS_MARKER = re.compile(r'"isAccessibleForFree"\s*:\s*(?:false|"false")', re.I)
MAIN_MARKER = re.compile(r"article[-_ ]?(?:body|content)|story[-_ ]?(?:body|content)|post[-_ ]?content", re.I)
PRINT_BODY = re.compile(r"(?:^|\s)(?:article-main|article__body|story_text|postBody|entry-content|snm-text)(?:$|\s)", re.I)
PRINT_IGNORE = re.compile(r"(?:^|[\s_-])(?:article-main__more|support|explore|sharing|sharebar|tags|tag-list|"
                          r"carousel|slideshow|gallery|socialshare|article-footer|article-citation|article-licence|"
                          r"article-past-versions|article-block__recirc)(?:$|[\s_-])", re.I)
PRINT_CLUTTER = re.compile(r"^(?:per e-mail teilen|link kopieren|copied to clipboard|share this article|"
                           r"after newsletter promotion|live blog live updates|published \d+ \w+ ago)\b", re.I)
FEED_CONTINUATION = re.compile(r"^(?:read|continue reading) (?:the )?full (?:article|story)[.…]*$", re.I)
VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
SKIP = frozenset("aside button footer form header iframe nav noscript script style svg template".split())
BLOCK = {"p": "p", "h2": "h2", "h3": "h3", "li": "bullet", "pre": "code", "blockquote": "quote"}


def tidy(value):
    return " ".join(html.unescape(value).split())


def clean_url(url):
    try:
        parts = urlsplit(url)
        if (parts.scheme != "https" or not parts.hostname or parts.username
                or parts.password or parts.port not in (443, None)):
            return ""
        if any(char in url for char in ("\r", "\n", "\t", "\\")):
            return ""
        query = [(key, value) for key, value in parse_qsl(parts.query, keep_blank_values=True)
                 if key.lower() not in TRACKING and not key.lower().startswith("utm_")]
        return urlunsplit(("https", parts.hostname.lower(), parts.path or "/", urlencode(query), ""))
    except ValueError:
        return ""


def allowed_url(url, hosts):
    cleaned = clean_url(url)
    if not cleaned:
        return False
    host = urlsplit(cleaned).hostname
    return any(host == candidate or host.endswith("." + candidate) for candidate in hosts)


def validate_destination(url, hosts):
    if not allowed_url(url, hosts):
        raise ValueError("The destination is outside the source’s supported domains.")
    host = urlsplit(url).hostname
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(result[4][0]).is_global for result in addresses):
        raise ValueError("The source did not resolve to public addresses.")


class PublisherRedirect(HTTPRedirectHandler):
    max_redirections = 4

    def __init__(self, hosts):
        self.hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_destination(newurl, self.hosts)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, hosts, limit, accept):
    validate_destination(url, hosts)
    opener = build_opener(ProxyHandler({}), PublisherRedirect(hosts))
    request = Request(url, headers={
        "User-Agent": "SevenNews/1.0 (personal RSS reader)",
        "Accept": accept,
    })
    with opener.open(request, timeout=7) as response:
        body = response.read(limit + 1)
        if len(body) > limit:
            raise ValueError("Response exceeded the reader’s size limit.")
        return body, response.headers.get_content_type(), response.headers.get_content_charset()


class ArticleHTML(HTMLParser):
    def __init__(self, *, printable=False):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.open_blocks = []
        self.blocks = []
        self.metadata = {}
        self.authors = []
        self.printable = printable

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "meta":
            key = attrs.get("name") or attrs.get("property")
            if key and attrs.get("content"):
                value = attrs["content"].strip()
                self.metadata.setdefault(key.lower(), value)
                if key.lower() == "citation_author" and value and value not in self.authors:
                    self.authors.append(value)
        if tag == "br":
            self.handle_data("\n")
        if tag in VOID:
            return
        parent = self.stack[-1] if self.stack else ("", False, 0, False)
        label = " ".join(attrs.get(key) or "" for key in ("id", "class", "role"))
        if self.printable:
            label += " " + (attrs.get("data-testid") or "")
        excluded = parent[1] or tag in SKIP or bool(IGNORE.search(label))
        if self.printable and PRINT_IGNORE.search(label):
            excluded = True
        priority = parent[2]
        if tag == "main":
            priority = max(priority, 1)
        if tag == "article" or MAIN_MARKER.search(label) or attrs.get("itemprop") == "articleBody":
            priority = 2
        if self.printable and PRINT_BODY.search(label):
            priority = 3
        swiss_text = self.printable and tag == "section" and "snm-text" in label.split()
        self.stack.append((tag, excluded, priority, swiss_text))
        kind = "p" if tag == "span" and parent[3] else BLOCK.get(tag)
        if kind and not excluded:
            if tag == "p" and self.open_blocks and self.open_blocks[-1][1] in ("bullet", "quote"):
                return
            self.open_blocks.append((len(self.stack), kind, priority, []))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                self.close_after(index)
                del self.stack[index:]
                return

    def close_after(self, index):
        while self.open_blocks and self.open_blocks[-1][0] > index:
            _, kind, priority, parts = self.open_blocks.pop()
            raw = "".join(parts)
            line = raw.strip("\n") if kind == "code" else tidy(raw)
            if line and (kind != "p" or len(line) >= 12):
                self.blocks.append((priority, {"type": kind, "text": line}))

    def handle_data(self, data):
        if self.open_blocks and self.stack and not self.stack[-1][1]:
            self.open_blocks[-1][3].append(data)

    def result(self, minimum=120, *, strict=False):
        self.close_after(0)
        for floor in ((3, 2) if strict else (2, 1, 0)):
            blocks = [block for priority, block in self.blocks if priority >= floor]
            if strict:
                blocks = [block for block in blocks if not PRINT_CLUTTER.search(block["text"])]
            word_count = sum(len(block["text"].split()) for block in blocks if block["type"] != "h2")
            if word_count >= minimum:
                return blocks if strict else blocks[:180]
        return []


class PlainHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.skip += 1
        if tag in BLOCK or tag == "br":
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.skip = max(0, self.skip - 1)
        if tag in BLOCK:
            self.parts.append(" ")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def plain(value):
    parser = PlainHTML()
    parser.feed(value)
    return tidy("".join(parser.parts))


def arxiv_abstract(text):
    return re.sub(r"^arXiv:\S+\s+Announce Type:.*?\bAbstract:\s*", "", text, count=1)


def arxiv_pdf(url):
    address = urlsplit(url)
    if address.hostname not in ("arxiv.org", "www.arxiv.org"):
        return ""
    paper = re.fullmatch(r"/abs/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?)", address.path)
    return "https://arxiv.org/pdf/" + paper[1] if paper else ""


def feed_preview(blocks):
    return any(FEED_CONTINUATION.fullmatch(block["text"]) for block in blocks[-3:])


def field(node, *names):
    for name in names:
        for child in node:
            if child.tag.rsplit("}", 1)[-1] == name:
                if child.text and len(child) == 0:
                    value = child.text.strip()
                else:
                    value = "".join(child.itertext()).strip()
                if value:
                    return value
    return ""


def entry_url(node, feed_url):
    for link in node:
        if link.tag.rsplit("}", 1)[-1] == "link" and link.attrib.get("rel", "alternate") == "alternate":
            value = link.attrib.get("href") or (link.text or "").strip()
            if value:
                return clean_url(urljoin(feed_url, value))
    return ""


def publication_date(value):
    if not value:
        return ""
    for parse in (datetime.fromisoformat, parsedate_to_datetime):
        try:
            result = parse(value)
            if not result.tzinfo:
                result = result.replace(tzinfo=timezone.utc)
            return result.astimezone(timezone.utc).isoformat(timespec="seconds")
        except (TypeError, ValueError, OverflowError):
            pass
    return ""


def article_id(url):
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def parse_feed(data, source):
    if b"<!doctype" in data.lower():
        raise ValueError("The feed includes an unsupported document type.")
    root = ET.fromstring(data)
    root_name = root.tag.rsplit("}", 1)[-1].lower()
    if root_name not in ("rss", "feed", "rdf"):
        raise ValueError("The source did not return an RSS or Atom feed.")
    science_daily = source["id"] in SCIENCE_DAILY_SOURCES
    arxiv = source["id"] == "arxiv"
    articles = []
    for entry in (node for node in root.iter() if node.tag.rsplit("}", 1)[-1] in ("item", "entry")):
        if len(articles) >= 42:
            break
        url = entry_url(entry, source["url"])
        title = plain(field(entry, "title"))[:420]
        if not title or not allowed_url(url, source["hosts"]):
            continue
        if re.match(r"^\s*(?:anzeige|sponsored|advertisement|advertorial|werbung)\s*[:|–—-]", title, re.I):
            continue
        tags = [tidy(child.attrib.get("term") or child.text or "")[:80] for child in entry
                if child.tag.rsplit("}", 1)[-1] in ("category", "subject")]
        raw_body = field(entry, "encoded", "content")
        locked = (title.casefold().startswith("heise+")
                  or any("heise+" in tag.casefold() for tag in tags)
                  or bool(ACCESS_MARKER.search(raw_body)))
        preview = field(entry, "summary", "description")
        use_feed_body = not locked and not science_daily
        description = plain(preview or (raw_body if use_feed_body else ""))
        parser = ArticleHTML()
        if raw_body and use_feed_body:
            parser.feed(raw_body)
        article = {
            "id": article_id(url), "title": title, "url": url, "source_id": source["id"],
            "source": source["name"], "category": source["category"], "kind": source.get("kind", "Article"),
            "language": source["language"], "date": publication_date(field(entry, "published", "pubDate", "updated", "date")),
            "summary": description if science_daily or arxiv else description[:900],
            "tags": list(dict.fromkeys(filter(None, tags)))[:18],
            "locked": locked, "feed_blocks": parser.result(),
        }
        if arxiv:
            article["summary"] = arxiv_abstract(description)
            if pdf := arxiv_pdf(url):
                article["pdf"] = pdf
        articles.append(article)
    return articles


def feed_articles(source):
    data, _, _ = fetch(source["url"], source["hosts"], MAX_FEED, "application/atom+xml, application/rss+xml, application/xml, text/xml")
    return parse_feed(data, source)


def find_open_pdf(doi, email):
    if not doi or not email or not re.fullmatch(r"10\.\d{4,9}/[^\s?#]+", doi):
        return ""
    url = "https://api.unpaywall.org/v2/" + doi + "?" + urlencode({"email": email})
    try:
        body, _, _ = fetch(url, ("api.unpaywall.org",), 600_000, "application/json")
        result = json.loads(body)
        location = result.get("best_oa_location") or {}
        pdf = clean_url(location.get("url_for_pdf") or "")
        if result.get("is_oa") is True and allowed_url(pdf, PAPER_HOSTS):
            return pdf
    except (OSError, ValueError):
        pass
    return ""


def article_body(article, hosts, unpaywall_email, *, printable=False):
    paper = article["kind"] != "Article"
    science_daily = article.get("source_id") in SCIENCE_DAILY_SOURCES
    if article.get("pdf"):
        return {"mode": "paper", "blocks": [], "pdf": article["pdf"]}
    if article.get("locked"):
        return {"mode": "restricted", "blocks": []}
    feed_blocks = article.get("feed_blocks") or []
    if feed_blocks and not printable and not science_daily and not feed_preview(feed_blocks):
        return {"mode": "full", "blocks": feed_blocks}
    try:
        data, content_type, charset = fetch(article["url"], hosts, MAX_ARTICLE, "text/html")
    except HTTPError as error:
        error.close()
        return {"mode": "preview", "blocks": [], "reason": "The publisher did not return the article."}
    except (URLError, OSError, ValueError):
        return {"mode": "preview", "blocks": [], "reason": "The publisher could not be reached."}
    if content_type not in ("text/html", "application/xhtml+xml"):
        return {"mode": "preview", "blocks": []}
    try:
        page = data.decode(charset or "utf-8", errors="replace")
    except LookupError:
        page = data.decode("utf-8", errors="replace")
    strict = printable or science_daily or article.get("source_id") == "national-museum"
    parser = ArticleHTML(printable=strict)
    parser.feed(page)
    locked = bool(ACCESS_MARKER.search(page))
    if paper:
        doi = parser.metadata.get("citation_doi", "")
        if not locked and article.get("source_id") == "fossil-record":
            address = urlsplit(article["url"])
            pdf = clean_url(parser.metadata.get("citation_pdf_url", ""))
            license_url = parser.metadata.get("dc.rights", "").removeprefix("http://").removeprefix("https://")
            if (address.hostname == "fr.pensoft.net" and re.fullmatch(r"/article/\d+/", address.path)
                    and pdf == "https://fr.pensoft.net" + address.path + "download/pdf/"
                    and license_url.rstrip("/") == "creativecommons.org/licenses/by/4.0"):
                return {"mode": "paper", "blocks": [], "pdf": pdf, "doi": doi,
                        "summary": plain(parser.metadata.get("citation_abstract", "")),
                        "author": parser.metadata.get("author", ""),
                        "license": "https://creativecommons.org/licenses/by/4.0/"}
        pdf = find_open_pdf(doi, unpaywall_email)
        if pdf:
            return {"mode": "paper", "blocks": [], "pdf": pdf, "doi": doi}
        if locked:
            return {"mode": "restricted", "blocks": [], "doi": doi}
    if locked:
        return {"mode": "restricted", "blocks": []}
    blocks = parser.result(strict=strict)
    if blocks:
        if printable and any(re.search(
            r"\b(?:read|continue reading) (?:the )?(?:full article|full story|rest of this article)\b|"
            r"\b(?:subscribe|sign in|log in) to (?:continue|read the rest)\b",
            block["text"], re.I,
        ) for block in blocks[-4:]):
            return {"mode": "preview", "blocks": []}
        if printable and article["source_id"].startswith("heise-"):
            advertising = next((i for i, block in enumerate(blocks)
                                if re.match(r"^heise\+\s+ab\b", block["text"], re.I)), None)
            if advertising is not None:
                blocks = blocks[:advertising]
        if printable and article["source_id"] == "guardian-world":
            while blocks and blocks[-1]["type"] == "bullet" and len(blocks[-1]["text"].split()) <= 5:
                blocks.pop()
        if not blocks:
            return {"mode": "preview", "blocks": []}
        reading = {"mode": "full", "blocks": blocks}
        if printable:
            reading["author"] = parser.metadata.get("author") or ", ".join(parser.authors)
        if printable and article["category"] == "Paleontology":
            image = clean_url(parser.metadata.get("og:image", ""))
            if allowed_url(image, FOSSIL_IMAGE_HOSTS):
                reading["image"] = image
                reading["imageAlt"] = parser.metadata.get("og:image:alt", "")
        return reading
    return {"mode": "preview", "blocks": []}
