"use strict";

function createNewspaper({content, request, escapeHTML, safeLink, formattedDate}) {
  const slots = {Switzerland: 1, World: 2, Technology: 2, Science: 1, History: 1, Paleontology: 1};
  const labels = {Technology: "AI & computer science"};
  const technology = /\b(?:AI|KI|software|linux|kernel|modelle?|machine learning|inference|benchmark|security|browser|compiler|datenbank|rechenzentrum|processor|open.source|programming|networks?|algorithm)\b/i;
  const lowValue = /\b(?:advertorial|sponsored|giveaway|deals?|podcast|newsletter|gewinnspiel|anzeige|angebot|livestream|buying guide|review|testbericht|so reagieren sie|how to get)\b/i;
  const publicInterest = {
    Switzerland: /\b(?:abstimmung|bundesrat|nationalrat|ständerat|gesetz|referendum|schweiz|wahl|kanton)\b/i,
    World: /\b(?:election|government|parliament|negotiations|peace|trade|climate|ceasefire|treaty|court)\b/i,
    Technology: /\b(?:linux|security|exploit|software|semiconductor|benchmark|patch|regulat\w+|research|forsch\w+)\b/i,
  };
  const printSources = {Science: "ScienceDaily", Paleontology: "ScienceDaily Paleontology", History: "Swiss National Museum"};
  let researchRequest;

  function research() {
    const date = new Date().toDateString();
    if (researchRequest?.date !== date) {
      researchRequest = {date, data: request("/api/research").catch(() => ({}))};
    }
    return researchRequest.data;
  }

  function citation(paper, label) {
    if (!paper || !safeLink(paper.url)) return "";
    const meta = [paper.authors, paper.journal, paper.date].filter(Boolean).join(" · ");
    return `<aside class="edition-citation"><p class="eyebrow">${escapeHTML(label)}</p>
      <h3><a href="${safeLink(paper.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(paper.title)}</a></h3>
      <p class="story-meta">${escapeHTML(meta)}</p>
      ${paper.ranked ? '<p class="field-hint">' + escapeHTML(paper.field) + ' · ' + Number(paper.citations)
        + ' Crossref citations · Among the higher-cited papers in selected journals over the past year.</p>' : ""}
    </aside>`;
  }

  function lead() {
    const {wisdom, book, philosophy} = editorialFor();
    return `<section class="daily-editorial" aria-label="Daily reading">
      <div class="daily-wisdom"><p class="eyebrow">Daily wisdom</p><p>${escapeHTML(wisdom)}</p></div>
      <div class="daily-editorial-grid">
        <section><p class="eyebrow">Book of the day</p><h2>${escapeHTML(book[0])}</h2>
        <p class="story-meta">${escapeHTML(book[1])}</p><p>${escapeHTML(book[3])}</p>
        <details><summary>Read the rest of the summary</summary><p>${escapeHTML(book[4])}</p>
        <p><a href="${safeLink(book[2])}" target="_blank" rel="noopener noreferrer">Read about the author</a></p></details></section>
        <section><p class="eyebrow">Philosophy today</p><h2><a href="#philosophy">${escapeHTML(philosophy[0])}</a></h2>
        <p class="story-meta">${escapeHTML(philosophy[1])}</p><p>${escapeHTML(philosophy[3])}</p>
        <p><a href="#philosophy">Read the article and see recent research</a></p></section>
      </div>
    </section>`;
  }

  function feature(label, entry) {
    const [title, subtitle, source, ...paragraphs] = entry;
    const archaeology = entry === fossilFeatures[0];
    return `<article class="edition-article">
      <header class="edition-intro"><p class="eyebrow">${escapeHTML(label)}</p><h3>${escapeHTML(title)}</h3>
      <p class="edition-byline">${escapeHTML(subtitle)}</p></header>
      ${archaeology ? `<figure class="edition-image"><img src="archaeopteryx.jpg" alt="Skull detail of the Berlin Archaeopteryx fossil">
        <figcaption><a href="https://commons.wikimedia.org/wiki/File:Berlin_Archaeopteryx_-_detail_of_skull.jpg">Emily Willoughby, Wikimedia Commons</a> ·
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></figcaption></figure>` : ""}
      ${paragraphs.map(paragraph => "<p>" + escapeHTML(paragraph) + "</p>").join("")}
      <p class="edition-source"><a href="${safeLink(source)}">Reading source</a></p>
    </article>`;
  }

  function article(story) {
    const tags = {h2: "h4", h3: "h4", p: "p", quote: "blockquote", code: "pre", bullet: "p"};
    const body = story.blocks.map(block => {
      const tag = tags[block.type] || "p";
      return "<" + tag + ">" + (block.type === "bullet" ? "• " : "") + escapeHTML(block.text) + "</" + tag + ">";
    }).join("");
    const date = formattedDate(story.date);
    const image = safeLink(story.image);
    return `<article class="edition-article">
      <header class="edition-intro"><p class="eyebrow">${escapeHTML(labels[story.category] || story.category)}</p><h3>${escapeHTML(story.title)}</h3>
      <p class="edition-byline"><a href="${safeLink(story.url)}">${escapeHTML(story.source)}</a> · ${escapeHTML(date)}</p></header>
      ${image ? `<figure class="edition-image"><img src="${image}" alt="${escapeHTML(story.imageAlt || "Publisher’s article image")}">
        <figcaption>${escapeHTML(story.source)} · <a href="${safeLink(story.url)}">Original article and image credit</a></figcaption></figure>` : ""}
      ${body}
    </article>`;
  }

  async function recentStories(articles, category, count) {
    const fresh = Date.now() - 86_400_000;
    const cutoff = Date.now() - (category === "History" ? 14 : 7) * 86_400_000;
    const priority = story => (Date.parse(story.date) >= fresh ? 2 : 0)
      + (publicInterest[category]?.test(story.title) ? 1 : 0)
      + (story.source === printSources[category] ? 3 : 0);
    const candidates = articles.filter(story =>
      story.category === category && story.kind === "Article" && !story.starter && Date.parse(story.date) >= cutoff
      && story.rating >= 0 && !lowValue.test(story.title)
      && (category !== "Technology" || technology.test([story.title, ...story.tags].join(" "))))
      .sort((a, b) => priority(b) - priority(a));
    const stories = [];
    let words = 0;
    const maxLength = {Technology: 800, World: 800, Switzerland: 1_300, Science: 1_350, History: 1_800, Paleontology: 1_150}[category];
    const limit = count > 1 ? 800 : maxLength;
    for (const candidate of candidates.slice(0, 5)) {
      const story = await request("/api/print-article/" + candidate.id).catch(() => null);
      if (story?.mode !== "full" || !story.blocks?.length) continue;
      const length = story.blocks.reduce((total, block) => total + block.text.trim().split(/\s+/).length, 0);
      if (length < 120 || length > maxLength || words + length > limit) continue;
      if (stories.some(previous => previous.title === story.title)) continue;
      stories.push(story);
      words += length;
      if (stories.length === count || limit - words < 220) break;
    }
    return stories;
  }

  function printContents(stories, references, today, hosted) {
    const {wisdom, book, philosophy, fossil, knowledge} = editorialFor(today);
    const date = formattedDate(today.toISOString(), {weekday: "long", month: "long", day: "numeric", year: "numeric"});
    const section = (category) => {
      const items = stories[category] || [];
      return items.length ? items.map(article).join("")
        : readingBackground[category] ? feature((labels[category] || category) + " · background", readingBackground[category]) : "";
    };
    const sheet = (title, html) => `<section class="edition-sheet"><h2 class="edition-section">${title}</h2>
      <div class="edition-columns">${html}</div></section>`;
    const inside = sheet("Switzerland &amp; the world", section("Switzerland") + section("World"))
      + sheet("Science, technology &amp; history", section("Technology") + section("Science") + section("History"))
      + sheet("Paleontology &amp; general knowledge", section("Paleontology") + feature("Fossil feature", fossil)
        + feature("General knowledge", knowledge));
    return `<section class="edition-sheet edition-front">
      <header class="edition-masthead"><img src="sven-mark.png" alt="" width="38" height="38">
        <h2>SEVEN.</h2><p class="edition-tagline">A daily exploration of things worth knowing</p><p>${date}</p></header>
      <div class="edition-wisdom"><h3>Daily wisdom</h3><p>${escapeHTML(wisdom)}</p></div>
      <div class="edition-columns">${feature("Book of the day", book)}${feature("Philosophy", philosophy)}
        ${citation(references.philosophy, "Recent philosophy research")}
        ${citation(references.paper, "Research paper of the day")}</div>
      </section>${hosted ? inside : '<div class="edition-flow">' + inside + "</div>"}`;
  }

  async function render(overview) {
    if (content.querySelector(".newspaper")) return;
    const hosted = Boolean(window.sevenNewsPages);
    const today = new Date();
    content.innerHTML = `<section class="newspaper">
      <div class="newspaper-tools"><a href="#today">← Today</a>
        <button class="button primary" id="print-newspaper" type="button" disabled>Print / Save PDF</button></div>
      <p class="newspaper-note" role="status">${hosted ? 'Preparing the reading edition…'
        : 'Checking publishers for complete articles…'}</p>
      <div class="edition-paper"></div>
    </section>`;
    const root = content.firstElementChild;
    const storiesRequest = hosted ? Promise.resolve({}) : Promise.all(Object.entries(slots).map(
      async ([category, count]) => [category, await recentStories(overview?.articles || [], category, count)]
    )).then(Object.fromEntries);
    const [stories, references] = await Promise.all([storiesRequest, research()]);
    if (!root.isConnected) return;
    const newspaper = root.querySelector(".edition-paper");
    newspaper.innerHTML = printContents(stories, references, today, hosted);
    await Promise.allSettled([...newspaper.querySelectorAll("img")].map(img => img.decode().catch(() => img.closest("figure")?.remove())));
    if (!root.isConnected) return;
    const status = root.querySelector(".newspaper-note");
    status.innerHTML = hosted ? 'This reading edition includes original features. <a href="http://localhost:8080/#newspaper">Open the private reader for full news stories.</a>'
      : "The edition uses complete accessible stories and labeled background features where a news story is unavailable.";
    const button = root.querySelector("#print-newspaper");
    button.disabled = false;
    button.addEventListener("click", () => window.print());
  }

  async function philosophy() {
    if (content.querySelector(".philosophy-page")) return;
    const today = editorialFor();
    content.innerHTML = `<div class="philosophy-page">
      <p class="learn-back"><a href="#learn">← Learning library</a></p>
      <div class="page-intro"><h1 tabindex="-1">Philosophy</h1></div>
      <div class="daily-wisdom"><p class="eyebrow">Daily wisdom</p><p>${escapeHTML(today.wisdom)}</p></div>
      ${feature("Book of the day", today.book)}${feature("Philosophy today", today.philosophy)}
      <div id="philosophy-research" role="status"></div>
    </div>`;
    const target = content.querySelector("#philosophy-research");
    const references = await research();
    if (target.isConnected) target.innerHTML = citation(references.philosophy, "Recent philosophy research");
  }

  return {lead, render, philosophy};
}
