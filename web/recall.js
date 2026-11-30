"use strict";

function createRecall({content, escapeHTML, safeLink, notify}) {
  const key = "sevennews.recall.v1";
  const day = 24 * 60 * 60 * 1000;
  const intervals = [1, 3, 7, 14, 30];
  const date = new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"});
  let draft = null;
  let timer;

  function readCards() {
    return JSON.parse(localStorage.getItem(key) || "[]");
  }

  function saveCards(cards) {
    localStorage.setItem(key, JSON.stringify(cards));
  }

  function sourceLink(card) {
    const url = safeLink(card.url);
    return url ? '<a href="' + url + '" target="_blank" rel="noopener noreferrer">Open original article</a>' : "";
  }

  function cardForm(card, editing) {
    return `<section class="topic-panel recall-panel">
      <h2>${editing ? "Edit card" : "New card"}</h2>
      ${card.title ? '<p class="story-meta">' + escapeHTML(card.title) + "</p>" : ""}
      <form id="recall-card-form" data-id="${escapeHTML(card.id)}"
        data-title="${escapeHTML(card.title)}" data-url="${escapeHTML(card.url)}">
        <label for="recall-question">Question</label>
        <input id="recall-question" name="question" required maxlength="280"
          placeholder="What did the researchers find?" value="${escapeHTML(card.question)}">
        <label for="recall-answer">Reference answer</label>
        <textarea id="recall-answer" name="answer" required rows="4" maxlength="1600"
          aria-describedby="recall-answer-hint">${escapeHTML(card.answer)}</textarea>
        <p class="field-hint" id="recall-answer-hint">Write one fact or idea from memory, then check it against the source.</p>
        <div class="recall-actions">
          <button type="submit" class="button primary">Save card</button>
          <a href="#recall${editing ? "/cards" : ""}">Cancel</a>
          ${sourceLink(card)}
        </div>
      </form>
    </section>`;
  }

  function cardList(cards) {
    if (!cards.length) return '<p class="empty">Your cards will appear here.</p>';
    return '<ul class="recall-list">' + cards.map(card => `<li>
      <div><a class="followed-title" href="#recall/${escapeHTML(card.id)}">${escapeHTML(card.question)}</a>
      <p class="story-meta">${card.due <= Date.now() ? "Ready for review" : date.format(card.due)}</p></div>
      <button type="button" class="text-button danger" data-recall-remove="${escapeHTML(card.id)}"
        aria-label="Remove card: ${escapeHTML(card.question)}">Remove</button></li>`).join("") + "</ul>";
  }

  function review(cards) {
    const now = Date.now();
    const due = cards.filter(card => card.due <= now);
    const card = due[0];
    if (!card) {
      const next = cards[0];
      if (next) {
        const hash = location.hash;
        timer = setTimeout(() => {
          if (location.hash === hash) render(undefined, true);
        }, Math.min(next.due - now, 2 ** 31 - 1));
      }
      return `<section class="topic-panel recall-panel">
        <h2>${next ? "You're caught up" : "Make your first card"}</h2>
        <p>${next ? "Next review " + date.format(next.due)
          : "Open a story and choose Practice recall, or add a question about anything you’re learning."}</p>
      </section>`;
    }
    return `<section class="topic-panel recall-panel">
      <p class="story-meta">${due.length} ${due.length === 1 ? "card" : "cards"} due</p>
      ${card.title ? '<p class="story-meta">' + escapeHTML(card.title) + "</p>" : ""}
      <h2 id="recall-prompt" tabindex="-1">${escapeHTML(card.question)}</h2>
      <form id="recall-review-form" data-id="${escapeHTML(card.id)}" data-due="${card.due}">
        <label for="recall-attempt">Your answer <span>optional</span></label>
        <textarea id="recall-attempt" rows="3" maxlength="1600" placeholder="Try to answer from memory"></textarea>
        <div id="recall-feedback">
          <button class="button primary" type="submit">Reveal answer</button>
        </div>
      </form>
    </section>`;
  }

  function render(page, force = false) {
    const hash = location.hash;
    if (!force && content.firstElementChild?.dataset.recallPage === hash) return;
    clearTimeout(timer);
    let panel;
    try {
      const cards = readCards().sort((a, b) => a.due - b.due);
      const editing = cards.find(card => card.id === page);
      if (page === "new") panel = cardForm(draft || {}, false);
      else if (page === "cards") panel = cardList(cards);
      else if (editing) panel = cardForm(editing, true);
      else panel = review(cards);
      draft = null;
    } catch {
      panel = '<p class="form-status" role="alert">SevenNews could not load your cards from browser storage.</p>';
    }
    content.innerHTML = `<div class="recall-page" data-recall-page="${escapeHTML(hash)}">
      <div class="page-intro"><div>
        <h1 tabindex="-1">Recall</h1>
        <p>Practice remembering what you read. Cards are saved in this browser.</p>
      </div></div>
      <nav class="recall-actions recall-nav" aria-label="Recall">
        <a class="button ${!page ? "primary" : "secondary"}" href="#recall"${!page ? ' aria-current="page"' : ""}>Review</a>
        <a class="button ${page === "new" ? "primary" : "secondary"}" href="#recall/new"${page === "new" ? ' aria-current="page"' : ""}>Add card</a>
        <a class="button ${page === "cards" ? "primary" : "secondary"}" href="#recall/cards"${page === "cards" ? ' aria-current="page"' : ""}>My cards</a>
      </nav>
      ${panel}
    </div>`;
  }

  function fromArticle(story) {
    draft = {title: story.title, url: story.url, question: "What did I learn from this article?"};
    if (location.hash === "#recall/new") render("new", true);
    else location.hash = "recall/new";
  }

  content.addEventListener("submit", event => {
    const form = event.target;
    if (form.id !== "recall-card-form" && form.id !== "recall-review-form") return;
    event.preventDefault();
    try {
      const cards = readCards();
      const existing = cards.find(card => card.id === form.dataset.id);
      if (form.id === "recall-review-form") {
        if (!existing || existing.due !== Number(form.dataset.due)) {
          render(undefined, true);
          return;
        }
        form.querySelector("textarea").readOnly = true;
        form.querySelector("#recall-feedback").innerHTML = `<div class="recall-reference">
          <h3 tabindex="-1">Reference answer</h3><p>${escapeHTML(existing.answer)}</p>${sourceLink(existing)}
        </div>
        <p class="field-hint" id="recall-grade-label">How much did you remember before revealing the answer?</p>
        <div class="recall-actions" role="group" aria-labelledby="recall-grade-label">
          <button class="button secondary" type="button" data-recall-grade="missed">Missed</button>
          <button class="button secondary" type="button" data-recall-grade="partial">Partly recalled</button>
          <button class="button primary" type="button" data-recall-grade="recalled">Recalled</button>
        </div>`;
        form.querySelector("h3").focus();
        return;
      }

      const fields = new FormData(form);
      const question = fields.get("question").trim();
      const answer = fields.get("answer").trim();
      if (!question || !answer) {
        notify("Enter a question and a reference answer.");
        return;
      }
      if (form.dataset.id && !existing) {
        notify("This card was removed.");
        location.hash = "recall/cards";
        return;
      }
      if (existing) Object.assign(existing, {question, answer});
      else {
        const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
        cards.push({id, question, answer, due: Date.now(), step: 0,
          title: form.dataset.title || "", url: form.dataset.url || ""});
      }
      saveCards(cards);
      location.hash = existing ? "recall/cards" : "recall";
      notify(existing ? "Card updated." : "Card ready for review.");
    } catch {
      notify("Browser storage is unavailable. Your changes could not be saved.");
    }
  });

  content.addEventListener("click", event => {
    const button = event.target.closest("button[data-recall-grade], button[data-recall-remove]");
    if (!button) return;
    const {recallGrade, recallRemove} = button.dataset;
    if (recallRemove && !window.confirm("Remove this recall card?")) return;
    try {
      const cards = readCards();
      if (recallRemove) {
        saveCards(cards.filter(card => card.id !== recallRemove));
        render("cards", true);
        content.querySelector("h1").focus();
        notify("Card removed.");
        return;
      }
      const form = button.closest("form");
      const card = cards.find(item => item.id === form.dataset.id);
      if (card && card.due === Number(form.dataset.due)) {
        const recalled = recallGrade === "recalled";
        const missed = recallGrade === "missed";
        card.due = Date.now() + (recalled ? intervals[card.step] * day : missed ? 600_000 : day);
        card.step = recalled ? Math.min(card.step + 1, intervals.length - 1) : 0;
        saveCards(cards);
        notify("Next review " + date.format(card.due) + ".");
      }
      render(undefined, true);
      (content.querySelector("#recall-prompt") || content.querySelector("h1")).focus();
    } catch {
      notify("Browser storage is unavailable. Your changes could not be saved.");
    }
  });

  return {fromArticle, render};
}
