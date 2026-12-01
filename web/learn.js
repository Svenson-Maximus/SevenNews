"use strict";

function createLearn({content, escapeHTML, safeLink, recall}) {
  const wikipedia = "https://en.wikipedia.org";
  const license = "https://creativecommons.org/licenses/by-sa/4.0/";
  const shelves = [
    {name: "AI & computer science", topic: "technology", readings: [
      ["Transformer (deep learning architecture)", "How attention lets a model weigh different parts of its input."],
      ["Computational complexity theory", "What makes a problem easy or hard for a computer to solve?"],
      ["Public-key cryptography", "How two people can communicate securely without first sharing a secret."],
    ], sources: [
      ["Introduction to Algorithms", "Lecture notes on searching, sorting, graphs, and more.", "https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/pages/lecture-notes/", "MIT OpenCourseWare"],
    ]},
    {name: "Paleontology", topic: "paleontology", readings: [
      ["Feathered dinosaur", "Fossil evidence that traces feathers back beyond modern birds."],
      ["Burgess Shale", "How exceptional fossil preservation reveals soft-bodied Cambrian animals."],
      ["Cretaceous–Paleogene extinction event", "How geology and fossils record an extinction 66 million years ago."],
    ], sources: [
      ["How scientists date fossils", "A guide to relative dating and radiometric methods.", "https://humanorigins.si.edu/evidence/dating", "Smithsonian Institution"],
    ]},
    {name: "Science & how we know", topic: "science", readings: [
      ["Plate tectonics", "The evidence behind a theory that explains continents, earthquakes, and volcanoes."],
      ["Polymerase chain reaction", "How repeated cycles can make many copies of a fragment of DNA."],
      ["Replication crisis", "Why researchers try to repeat experiments and what happens when results differ."],
    ], sources: [
      ["How we find exoplanets", "Five methods astronomers use to detect planets around other stars.", "https://science.nasa.gov/exoplanets/facts/", "NASA Science"],
    ]},
    {name: "World history & society", topic: "history", readings: [
      ["Indian Ocean trade", "The sea routes that linked East Africa, the Middle East, and Asia."],
      ["History of writing", "How different societies began recording language and keeping accounts."],
      ["Demographic transition", "Why birth and death rates change as societies develop."],
    ], sources: [
      ["World History to 1500", "A global history textbook with maps, primary sources, and chapter exercises.", "https://openstax.org/books/world-history-volume-1/pages/1-introduction", "OpenStax"],
    ]},
    {name: "Switzerland", topic: "switzerland", readings: [
      ["Federal Constitution of the Swiss Confederation", "The framework for the federal government and the rights it protects."],
      ["Old Swiss Confederacy", "How the alliances that preceded modern Switzerland formed and expanded."],
      ["Languages of Switzerland", "How Switzerland’s languages vary by region and how their legal status differs."],
    ], sources: [
      ["Historical Dictionary of Switzerland", "A scholarly reference in German, French, and Italian.", "https://hls-dhs-dss.ch/de", "Historical Dictionary of Switzerland"],
      ["Voting rights in Switzerland", "Who can vote and take part in initiatives and referendums.", "https://www.ch.ch/en/political-system/political-rights/right-to-vote/", "Swiss authorities"],
    ]},
  ];
  const readings = shelves.flatMap(shelf => shelf.readings);
  const readingDate = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich", year: "numeric", month: "numeric", day: "numeric",
  });
  let pending;
  let dailyRoot;

  const searchPage = query => "#learn/search/" + encodeURIComponent(query);
  const articlePage = title => "#learn/article/" + encodeURIComponent(title);
  const wikiPage = title => wikipedia + "/wiki/" + encodeURIComponent(title.replaceAll(" ", "_"));
  const wikiSearch = query => wikipedia + "/w/index.php?search=" + encodeURIComponent(query);
  const outside = (url, label, className = "") => `<a class="${className}" href="${safeLink(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)}</a>`;

  function readingCard([title, description, url, source = "Wikipedia"]) {
    return `<li><h3>${url ? outside(url, title) : '<a href="' + articlePage(title) + '">' + escapeHTML(title) + "</a>"}</h3>
      <p>${escapeHTML(description)}</p><span class="story-meta">${escapeHTML(source)}</span></li>`;
  }

  function searchBar(query = "") {
    return `<form id="learn-search" class="learn-search" role="search" aria-label="Wikipedia">
      <label for="learn-query">Search English Wikipedia</label>
      <div><input type="search" id="learn-query" name="query" value="${escapeHTML(query)}" maxlength="120"
        placeholder="e.g. feathered dinosaurs, game theory" required autocomplete="off">
        <button type="submit" class="button primary">Search</button></div>
    </form>`;
  }

  function zurichDay(instant) {
    const parts = Object.fromEntries(readingDate.formatToParts(instant).map(part => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000;
  }

  // The Unix epoch began on Thursday. Offset the day so the weeks begin on Monday.
  const zurichWeek = instant => Math.floor((zurichDay(instant) + 3) / 7);

  function weeklyFeature(instant = new Date()) {
    const week = zurichWeek(instant);
    const reading = readings[week % readings.length];
    const topic = shelves.find(shelf => shelf.readings.includes(reading)).topic;
    return `<section class="learn-feature topic-${topic}" aria-labelledby="learn-feature-title" data-learn-week="${week}">
      <div><p class="story-meta">This week’s deep read · Wikipedia</p>
      <h2 id="learn-feature-title">${escapeHTML(reading[0])}</h2>
      <p>${escapeHTML(reading[1])}</p></div>
      <a class="button secondary" href="${articlePage(reading[0])}">Read article</a>
    </section>`;
  }

  function refreshWeek(instant = new Date()) {
    const feature = content.querySelector("[data-learn-week]");
    if (feature && Number(feature.dataset.learnWeek) !== zurichWeek(instant)) {
      feature.outerHTML = weeklyFeature(instant);
    }
  }

  function home() {
    return `<div class="page-intro"><div><h1 tabindex="-1">Learn</h1>
      <p>Deep reads on your interests and the world beyond them.</p></div>
      <div class="briefing-actions"><a href="#philosophy" class="button secondary">Philosophy today</a>
      <a href="#learn/news" class="button secondary">Learning in the news</a></div></div>
      ${searchBar()}
      <div id="learn-topics"></div>
      ${weeklyFeature()}
      <div class="learn-shelves">${shelves.map(shelf => `<section class="learn-shelf topic-${shelf.topic}">
        <h2>${escapeHTML(shelf.name)}</h2>
        <ul>${[...shelf.readings, ...shelf.sources].map(readingCard).join("")}</ul>
      </section>`).join("")}</div>`;
  }

  function updateTopics(mounted, topics) {
    const list = mounted.querySelector("#learn-topics");
    if (!list) return;
    const names = topics.slice(0, 8).map(topic => topic.name);
    const key = JSON.stringify(names);
    if (list.dataset.topics === key) return;
    list.dataset.topics = key;
    list.innerHTML = names.length ? `<nav class="learn-topics" aria-label="Look up your topics"><span>Your topics</span>
      ${names.map(name => '<a href="' + searchPage(name) + '">' + escapeHTML(name) + "</a>").join("")}</nav>` : "";
  }

  async function lookup(parameters, signal) {
    const query = new URLSearchParams({action: "query", origin: "*", format: "json", formatversion: "2", ...parameters});
    const response = await fetch(wikipedia + "/w/api.php?" + query, {
      signal,
      credentials: "omit",
      headers: {"Api-User-Agent": "SevenNews/1.0 (https://github.com/Svenson-Maximus/SevenNews)"},
    });
    if (!response.ok) throw new Error("Wikipedia request failed");
    const data = await response.json();
    if (data.error) throw new Error("Wikipedia returned an API error");
    return data.query?.pages || [];
  }

  function articleParameters(title, introduction = false) {
    return {
      titles: title, redirects: "1", prop: "extracts|info", inprop: "url",
      explaintext: "1", exsectionformat: "wiki", ...(introduction ? {exintro: "1"} : {}),
    };
  }

  function contributorCredit(page, url) {
    const revision = page.lastrevid ? wikipedia + "/w/index.php?oldid=" + encodeURIComponent(page.lastrevid) : url;
    return `Text by ${outside(revision, "Wikipedia contributors")} under ${outside(license, "CC BY-SA 4.0")}.`;
  }

  async function dailyArticle(title, introduction) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const [page] = await lookup(articleParameters(title, introduction), controller.signal);
      if (!page?.extract?.trim()) throw new Error("Wikipedia article text is unavailable.");
      return page;
    } finally {
      clearTimeout(timeout);
    }
  }

  function mountDailyArticle(card, title, prefix) {
    const intro = card.querySelector(".daily-reading-intro");
    const details = card.querySelector("details");
    const full = card.querySelector(".daily-reading-full");
    const heading = card.querySelector("h3");
    dailyArticle(title, true).then(page => {
      heading.textContent = page.title;
      const paragraphs = page.extract.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      intro.innerHTML = `<div class="reader-text">${paragraphs.slice(0, 3).map(text => "<p>" + escapeHTML(text) + "</p>").join("")}</div>
        <p class="reader-note learn-credit">${contributorCredit(page, page.fullurl || wikiPage(title))} Opening excerpt.</p>`;
    }).catch(() => { intro.textContent = "The introduction couldn’t load. Open the full article to try again."; });
    details.addEventListener("toggle", async () => {
      intro.hidden = details.open && full.dataset.ready === "true";
      if (!details.open || full.dataset.ready === "true" || full.dataset.loading === "true") return;
      full.dataset.loading = "true";
      full.textContent = "Loading article…";
      try {
        const page = await dailyArticle(title, false);
        heading.textContent = page.title;
        full.innerHTML = article(page, title, prefix, 4);
        full.dataset.ready = "true";
        intro.hidden = details.open;
      } catch {
        full.innerHTML = '<p class="reader-note" role="status">The article couldn’t load here.</p>'
          + outside(wikiPage(title), "Open on Wikipedia");
      } finally {
        delete full.dataset.loading;
      }
    });
  }

  function renderDaily(pools, instant = new Date()) {
    const anchor = content.querySelector("#daily-reads");
    if (!anchor || !pools?.history?.length || !pools?.evolution?.length) return;
    const day = zurichDay(instant);
    if (Number(dailyRoot?.dataset.day) === day) {
      if (anchor !== dailyRoot) anchor.replaceWith(dailyRoot);
      return;
    }
    const topics = [
      {label: "History", style: "history", titles: pools.history},
      {label: "Evolution & genetics", style: "science", titles: pools.evolution},
    ];
    const picks = topics.map(group => ({...group, title: group.titles[day % group.titles.length]}));
    anchor.dataset.day = String(day);
    anchor.setAttribute("aria-labelledby", "daily-reads-title");
    anchor.innerHTML = `<div class="section-heading"><h2 id="daily-reads-title">Daily reading</h2></div>
      ${picks.map(({label, style, title}) => `<article class="daily-reading-card topic-${style}">
        <header><p class="category">${escapeHTML(label)}</p><h3>${escapeHTML(title)}</h3></header>
        <div class="daily-reading-intro"><p class="reader-note" role="status">Loading introduction…</p></div>
        <details><summary>Read full article</summary><div class="daily-reading-full"></div></details>
      </article>`).join("")}`;
    dailyRoot = anchor;
    anchor.querySelectorAll(".daily-reading-card").forEach((card, index) =>
      mountDailyArticle(card, picks[index].title, "daily-section-" + index));
  }

  function results(pages, query) {
    if (!pages.length) return `<p class="empty">No English Wikipedia matches for “${escapeHTML(query)}”.</p>`;
    const rows = pages.sort((a, b) => a.index - b.index).map(page =>
      readingCard([page.title, page.extract || "Open this article to read more."])).join("");
    return `<ol class="learn-results">${rows}</ol>
      <p class="reader-note">Excerpts by Wikipedia contributors under ${outside(license, "CC BY-SA 4.0")}.</p>`;
  }

  function readText(text, prefix, headingFloor) {
    const headings = [];
    const body = text.split(/\r?\n/).map(line => {
      const value = line.trim();
      if (!value) return "";
      const section = /^(={2,6})\s*(.*?)\s*\1$/.exec(value);
      if (!section) return "<p>" + escapeHTML(value) + "</p>";
      const [, marker, title] = section;
      const level = marker.length;
      const id = prefix + "-" + headings.length;
      headings.push({id, title, level});
      const tag = "h" + Math.min(6, level + headingFloor - 2);
      return `<${tag} id="${id}" tabindex="-1">${escapeHTML(title)}</${tag}>`;
    }).join("");
    const sections = headings.filter(section => section.level === 2);
    const contents = sections.length ? `<details class="learn-contents"><summary>On this page</summary><ul>
      ${sections.map(({id, title}) => `<li><button type="button" class="text-button" data-learn-section="${id}">${escapeHTML(title)}</button></li>`).join("")}
      </ul></details>` : "";
    return contents + '<div class="reader-text learn-text">' + body + "</div>";
  }

  function article(page, title, prefix = "learn-section", headingFloor = 2) {
    const url = page?.fullurl || wikiPage(title);
    const excerpt = page?.extract?.trim();
    const original = outside(url, "Open on Wikipedia", "button secondary");
    if (!excerpt) return `<p class="empty">Wikipedia has no readable text extract for this title.</p>${original}`;
    return `<div class="reader-actions">
      <button class="button primary" type="button" data-learn-recall data-title="${escapeHTML(page.title)}"
        data-url="${escapeHTML(url)}">Practice recall</button>${original}</div>
      <p class="reader-note learn-credit">${contributorCredit(page, url)}
        Read the original for citations, illustrations, and tables.</p>
      ${readText(excerpt, prefix, headingFloor)}`;
  }

  async function load(page, value, mounted, controller) {
    const output = mounted.querySelector("#learn-output");
    const searching = page === "search";
    const parameters = searching
      ? {generator: "search", gsrsearch: value, gsrnamespace: "0", gsrlimit: "12",
        prop: "extracts", exintro: "1", explaintext: "1", exchars: "230", exlimit: "12"}
      : articleParameters(value);
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const pages = await lookup(parameters, controller.signal);
      if (!mounted.isConnected) return;
      if (!searching && pages[0]?.title) mounted.querySelector("h1").textContent = pages[0].title;
      output.innerHTML = searching ? results(pages, value) : article(pages[0], value);
    } catch {
      if (!mounted.isConnected) return;
      const url = searching ? wikiSearch(value) : wikiPage(value);
      output.innerHTML = '<p class="empty" role="status">This page couldn’t be loaded from Wikipedia.</p>'
        + outside(url, "Try on Wikipedia", "button secondary");
    } finally {
      clearTimeout(timeout);
    }
  }

  function render(topics, force = false) {
    const hash = location.hash;
    const mounted = content.firstElementChild;
    if (!force && mounted?.dataset.learnRoute === hash) {
      updateTopics(mounted, topics);
      return;
    }
    pending?.abort();
    const [, page, encoded] = hash.split("/");
    let value = "";
    try {
      value = decodeURIComponent(encoded || "").trim();
    } catch {}
    const searching = page === "search" && value && value.length <= 120;
    const reading = page === "article" && value && value.length <= 255 && !value.includes("|");
    const back = '<p class="learn-back"><a href="#learn">← Learning library</a></p>';
    let panel;
    if (searching || reading) {
      const heading = searching ? "Wikipedia search" : escapeHTML(value);
      panel = `${back}<div class="page-intro"><div><h1 tabindex="-1">${heading}</h1>
        ${reading ? '<p>Wikipedia article</p>' : ""}</div></div>
        ${searching ? searchBar(value) : ""}
        <div id="learn-output"><p class="empty" role="status">${searching ? "Searching" : "Loading article"}…</p></div>`;
    } else panel = home();
    content.innerHTML = `<div class="learn-page${reading ? " learn-article" : ""}" data-learn-route="${escapeHTML(hash)}">${panel}</div>`;
    if (searching || reading) {
      pending = new AbortController();
      load(page, value, content.firstElementChild, pending);
    } else updateTopics(content.firstElementChild, topics);
  }

  content.addEventListener("submit", event => {
    if (event.target.id !== "learn-search") return;
    event.preventDefault();
    const query = new FormData(event.target).get("query").trim();
    if (!query) return;
    const hash = searchPage(query);
    if (location.hash === hash) render([], true);
    else location.hash = hash;
  });

  content.addEventListener("click", event => {
    const button = event.target.closest("button[data-learn-section], button[data-learn-recall]");
    if (!button) return;
    const {learnSection, title, url} = button.dataset;
    if (learnSection) {
      const heading = document.getElementById(learnSection);
      heading?.focus({preventScroll: true});
      heading?.scrollIntoView();
    } else recall.fromArticle({title, url});
  });

  return {render, renderDaily, refreshWeek};
}
