"use strict";

function createNewspaper({content, request, escapeHTML, safeLink}) {
  let researchRequest;

  function research() {
    const date = new Date().toDateString();
    if (researchRequest?.date !== date) {
      researchRequest = {date, data: request("/api/research").catch(() => ({}))};
    }
    return researchRequest.data;
  }

  function wisdomBlock(wisdom) {
    return `<div class="daily-wisdom"><p class="eyebrow">Daily wisdom</p>
      <p class="wisdom-text">${escapeHTML(wisdom.text)}</p>
      <p class="story-meta">SEVEN. reflection inspired by
      <a href="${safeLink(wisdom.source)}" target="_blank" rel="noopener noreferrer">
      ${escapeHTML(wisdom.author)}, <cite>${escapeHTML(wisdom.work)}</cite></a></p></div>`;
  }

  function readingSource(url, credit) {
    const source = `<a href="${safeLink(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(credit?.label || "Reading source")}</a>`;
    return credit ? source + ` · <a href="${safeLink(credit.license)}">CC BY-SA 4.0</a>` : source;
  }

  function bookPreview(book, credit) {
    const [title, subtitle, url, first, ...more] = book;
    return `<section><p class="eyebrow">Book of the day</p><h2>${escapeHTML(title)}</h2>
      <p class="story-meta">${escapeHTML(subtitle)}</p><p>${escapeHTML(first)}</p>
      ${more.length ? '<details><summary>Read more about the book</summary>' + more.map(text => "<p>" + escapeHTML(text) + "</p>").join("") + "</details>" : ""}
      <p class="edition-source">${readingSource(url, credit)}</p></section>`;
  }

  function lead(editorial) {
    if (!editorial) return "";
    const {wisdom, book, bookCredit, philosophy} = editorial;
    return `<section class="daily-editorial" aria-label="Daily reading">
      ${wisdomBlock(wisdom)}
      <div class="daily-editorial-grid">
        ${bookPreview(book, bookCredit)}
        <section><p class="eyebrow">Philosophy today</p><h2><a href="#philosophy">${escapeHTML(philosophy[0])}</a></h2>
        <p class="story-meta">${escapeHTML(philosophy[1])}</p><p>${escapeHTML(philosophy[3])}</p>
        <p><a href="#philosophy">Read the article and see recent research</a></p></section>
      </div>
    </section>`;
  }

  function feature(label, entry, credit) {
    const [title, subtitle, source, ...paragraphs] = entry;
    return `<article class="edition-article">
      <header><p class="eyebrow">${escapeHTML(label)}</p><h3>${escapeHTML(title)}</h3>
      <p class="edition-byline">${escapeHTML(subtitle)}</p></header>
      ${paragraphs.map(paragraph => "<p>" + escapeHTML(paragraph) + "</p>").join("")}
      <p class="edition-source">${readingSource(source, credit)}</p>
    </article>`;
  }

  function render(editorial) {
    const hosted = Boolean(window.sevenNewsPages);
    content.innerHTML = `<section class="newspaper">
      <p class="learn-back"><a href="#today">← Today</a></p>
      <div class="page-intro"><div><h1>Print edition</h1><p>A4 · Three columns · 10 pt</p></div>
      <a class="button primary" id="print-newspaper" href="edition.pdf" target="_blank" rel="noopener">Open PDF</a></div>
      <p class="newspaper-note">${hosted ? "The public PDF contains original and openly licensed reading. The private reader prepares a personal edition with complete publisher articles."
        : "The private reader prepares today’s edition when you open it. It can take a moment to fetch complete articles."}</p>
      ${editorial ? wisdomBlock(editorial.wisdom) : ""}
    </section>`;
  }

  async function philosophy(editorial) {
    if (!editorial || content.querySelector(".philosophy-page")) return;
    content.innerHTML = `<div class="philosophy-page">
      <p class="learn-back"><a href="#learn">← Learning library</a></p>
      <div class="page-intro"><h1 tabindex="-1">Philosophy</h1></div>
      ${wisdomBlock(editorial.wisdom)}
      ${feature("Book of the day", editorial.book, editorial.bookCredit)}${feature("Philosophy today", editorial.philosophy)}
      <div id="philosophy-research" role="status"></div>
    </div>`;
    const target = content.querySelector("#philosophy-research");
    const {philosophy: paper} = await research();
    if (!target.isConnected || !paper || !safeLink(paper.url)) return;
    const meta = [paper.authors, paper.journal, paper.date].filter(Boolean).join(" · ");
    target.innerHTML = `<aside class="edition-citation"><p class="eyebrow">Recent philosophy research</p>
      <h3><a href="${safeLink(paper.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(paper.title)}</a></h3>
      <p class="story-meta">${escapeHTML(meta)}</p></aside>`;
  }

  return {lead, render, philosophy};
}
