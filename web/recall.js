"use strict";

function createRecall({content, escapeHTML, safeLink, notify}) {
  const newsKey = "sevennews.recall.v1";
  const spanishKey = "sevennews.recall.spanish.v1";
  const day = 24 * 60 * 60 * 1000;
  const intervals = [1, 3, 7, 14, 30];
  const date = new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"});
  const starterPhrases = [
    ["Estoy aprendiendo español.", "I'm learning Spanish."],
    ["¿Me lo puedes repetir?", "Can you repeat that for me?"],
    ["¿Puedes hablar más despacio?", "Can you speak more slowly?"],
    ["¿Qué significa esta palabra?", "What does this word mean?"],
    ["No lo sé.", "I don't know."],
    ["¿Dónde está la estación?", "Where is the station?"],
    ["¿Cuánto cuesta?", "How much does it cost?"],
    ["¿Qué me recomiendas?", "What do you recommend?"],
  ];
  let draft = null;
  let timer;

  function route() {
    const [, deck, subpage] = location.hash.split("/");
    const spanish = deck === "spanish";
    const page = spanish ? subpage : deck;
    return {
      spanish,
      page,
      root: spanish ? "#recall/spanish" : "#recall",
      key: spanish ? spanishKey : newsKey,
      direction: page === "to-english" ? "toEnglish" : "toSpanish",
    };
  }

  function readCards(key) {
    return JSON.parse(localStorage.getItem(key) || "[]");
  }

  function saveCards(key, cards) {
    localStorage.setItem(key, JSON.stringify(cards));
  }

  function newReview() {
    return {due: Date.now(), step: 0};
  }

  function newId() {
    return crypto.getRandomValues(new Uint32Array(4)).join("-");
  }

  function newPhrase(spanish, english) {
    return {id: newId(), spanish, english, toSpanish: newReview(), toEnglish: newReview()};
  }

  function translationCard(phrase, direction) {
    const toSpanish = direction === "toSpanish";
    return {
      id: phrase.id,
      ...phrase[direction],
      question: toSpanish ? phrase.english : phrase.spanish,
      answer: toSpanish ? phrase.spanish : phrase.english,
      questionLanguage: toSpanish ? "en" : "es",
      answerLanguage: toSpanish ? "es" : "en",
    };
  }

  function sourceLink(card) {
    const url = safeLink(card.url);
    return url ? '<a href="' + url + '" target="_blank" rel="noopener noreferrer">Open original article</a>' : "";
  }

  function cardForm(card, editing, {spanish, root}) {
    return `<section class="topic-panel recall-panel">
      <h2>${editing ? "Edit" : "New"} ${spanish ? "phrase" : "card"}</h2>
      ${card.title ? '<p class="story-meta">' + escapeHTML(card.title) + "</p>" : ""}
      <form id="recall-card-form" data-id="${escapeHTML(card.id)}"
        data-title="${escapeHTML(card.title)}" data-url="${escapeHTML(card.url)}">
        <label for="recall-question">${spanish ? "Spanish word or phrase" : "Question"}</label>
        <input id="recall-question" name="question" required maxlength="280"${spanish ? ' lang="es"' : ""}
          placeholder="${spanish ? "¿Cuánto cuesta?" : "What did the researchers find?"}"
          value="${escapeHTML(spanish ? card.spanish : card.question)}">
        <label for="recall-answer">${spanish ? "English meaning" : "Reference answer"}</label>
        <textarea id="recall-answer" name="answer" required rows="4" maxlength="1600"
          aria-describedby="recall-answer-hint">${escapeHTML(spanish ? card.english : card.answer)}</textarea>
        <p class="field-hint" id="recall-answer-hint">${spanish ? "Each phrase is reviewed in both directions."
          : "Write one fact or idea from memory, then check it against the source."}</p>
        <div class="recall-actions">
          <button type="submit" class="button primary">Save ${spanish ? "phrase" : "card"}</button>
          <a href="${root}${editing ? "/cards" : ""}">Cancel</a>
          ${sourceLink(card)}
        </div>
      </form>
    </section>`;
  }

  function cardList(cards, {spanish, root}) {
    if (!cards.length) return `<p class="empty">Your ${spanish ? "phrases" : "cards"} will appear here.</p>`;
    return '<ul class="recall-list">' + cards.map(card => {
      const label = escapeHTML(spanish ? card.spanish : card.question);
      const detail = spanish ? escapeHTML(card.english) : card.due <= Date.now() ? "Ready for review" : date.format(card.due);
      return `<li>
        <div><a class="followed-title" href="${root}/${escapeHTML(card.id)}"${spanish ? ' lang="es"' : ""}>${label}</a>
        <p class="story-meta">${detail}</p></div>
        <button type="button" class="text-button danger" data-recall-remove="${escapeHTML(card.id)}"
          aria-label="Remove ${spanish ? "phrase" : "card"}: ${label}">Remove</button></li>`;
    }).join("") + "</ul>";
  }

  function review(cards, {spanish}) {
    const now = Date.now();
    const due = cards.filter(card => card.due <= now);
    const card = due[0];
    if (!card) {
      const next = cards[0];
      if (next) {
        const hash = location.hash;
        timer = setTimeout(() => {
          if (location.hash === hash) render(true);
        }, Math.min(next.due - now, 2 ** 31 - 1));
      }
      return `<section class="topic-panel recall-panel">
        <h2>${next ? "You're caught up" : spanish ? "Start with a few phrases" : "Make your first card"}</h2>
        <p>${next ? "Next review " + date.format(next.due) : spanish ? "Add your own words and phrases, or try eight everyday phrases."
          : "Open a story and choose Practice recall, or add a question about anything you’re learning."}</p>
        ${spanish && !next ? '<div class="recall-actions"><button class="button secondary" type="button" data-recall-starter>Add starter phrases</button></div>' : ""}
      </section>`;
    }
    return `<section class="topic-panel recall-panel">
      <p class="story-meta">${due.length} ${due.length === 1 ? "card" : "cards"} due</p>
      ${card.title ? '<p class="story-meta">' + escapeHTML(card.title) + "</p>" : ""}
      <h2 id="recall-prompt" tabindex="-1"${spanish ? ' lang="' + card.questionLanguage + '"' : ""}>${escapeHTML(card.question)}</h2>
      <form id="recall-review-form" data-id="${escapeHTML(card.id)}" data-due="${card.due}">
        <label for="recall-attempt">${spanish ? card.answerLanguage === "es" ? "In Spanish" : "In English" : "Your answer"} <span>optional</span></label>
        <textarea id="recall-attempt" rows="3" maxlength="1600"
          ${spanish ? 'lang="' + card.answerLanguage + '" autocapitalize="off" spellcheck="false"' : ""}
          placeholder="${spanish ? "Try to translate from memory" : "Try to answer from memory"}"></textarea>
        <div id="recall-feedback">
          <button class="button primary" type="submit">Reveal answer</button>
        </div>
      </form>
    </section>`;
  }

  function navLink(label, href, selected) {
    return `<a class="button ${selected ? "primary" : "secondary"}" href="${href}"${selected ? ' aria-current="page"' : ""}>${label}</a>`;
  }

  function render(force = false) {
    const hash = location.hash;
    if (!force && content.firstElementChild?.dataset.recallPage === hash) return;
    clearTimeout(timer);
    const current = route();
    const {spanish, page, root, key, direction} = current;
    const reviewing = !page || page === "to-english";
    let panel;
    try {
      const cards = readCards(key);
      if (!spanish) cards.sort((a, b) => a.due - b.due);
      const editing = cards.find(card => card.id === page);
      if (page === "new") panel = cardForm(spanish ? {} : draft || {}, false, current);
      else if (page === "cards") panel = cardList(cards, current);
      else if (editing) panel = cardForm(editing, true, current);
      else {
        const queue = spanish ? cards.map(phrase => translationCard(phrase, direction)).sort((a, b) => a.due - b.due) : cards;
        panel = review(queue, current);
      }
      draft = null;
    } catch {
      panel = '<p class="form-status" role="alert">SevenNews could not load your cards from browser storage.</p>';
    }
    content.innerHTML = `<div class="recall-page" data-recall-page="${escapeHTML(hash)}">
      <div class="page-intro"><div>
        <h1 tabindex="-1">Recall</h1>
        <p>${spanish ? "Practice Spanish words and phrases. Progress is saved in this browser."
          : "Practice remembering what you read. Cards are saved in this browser."}</p>
      </div></div>
      <nav class="recall-decks" aria-label="Recall decks">
        <a href="#recall"${spanish ? "" : ' aria-current="true"'}>News &amp; learning</a>
        <a href="#recall/spanish"${spanish ? ' aria-current="true"' : ""}>Spanish</a>
      </nav>
      <nav class="recall-actions recall-nav" aria-label="Deck actions">
        ${navLink("Review", root, reviewing)}
        ${navLink(spanish ? "Add phrase" : "Add card", root + "/new", page === "new")}
        ${navLink(spanish ? "My phrases" : "My cards", root + "/cards", page === "cards")}
      </nav>
      ${spanish && reviewing ? `<nav class="recall-actions recall-direction" aria-label="Translation direction">
        <a href="${root}"${direction === "toSpanish" ? ' aria-current="true"' : ""}>English → Spanish</a>
        <a href="${root}/to-english"${direction === "toEnglish" ? ' aria-current="true"' : ""}>Spanish → English</a>
      </nav>` : ""}
      ${panel}
    </div>`;
  }

  function fromArticle(story) {
    draft = {title: story.title, url: story.url, question: "What did I learn from this article?"};
    if (location.hash === "#recall/new") render(true);
    else location.hash = "recall/new";
  }

  content.addEventListener("submit", event => {
    const form = event.target;
    if (form.id !== "recall-card-form" && form.id !== "recall-review-form") return;
    event.preventDefault();
    const {spanish, root, key, direction} = route();
    try {
      const cards = readCards(key);
      const existing = cards.find(card => card.id === form.dataset.id);
      if (form.id === "recall-review-form") {
        const card = spanish && existing ? translationCard(existing, direction) : existing;
        if (!card || card.due !== Number(form.dataset.due)) {
          render(true);
          return;
        }
        form.querySelector("textarea").readOnly = true;
        form.querySelector("#recall-feedback").innerHTML = `<div class="recall-reference">
          <h3 tabindex="-1">${spanish ? "Translation" : "Reference answer"}</h3>
          <p${spanish ? ' lang="' + card.answerLanguage + '"' : ""}>${escapeHTML(card.answer)}</p>${sourceLink(card)}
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
        notify(spanish ? "Enter a Spanish phrase and its English meaning." : "Enter a question and a reference answer.");
        return;
      }
      if (form.dataset.id && !existing) {
        notify(spanish ? "This phrase was removed." : "This card was removed.");
        location.hash = root + "/cards";
        return;
      }
      if (existing) Object.assign(existing, spanish ? {spanish: question, english: answer} : {question, answer});
      else if (spanish) cards.push(newPhrase(question, answer));
      else {
        cards.push({id: newId(), question, answer, ...newReview(),
          title: form.dataset.title || "", url: form.dataset.url || ""});
      }
      saveCards(key, cards);
      location.hash = existing ? root + "/cards" : root;
      notify(`${spanish ? "Phrase" : "Card"} ${existing ? "updated." : "ready for review."}`);
    } catch {
      notify("Browser storage is unavailable. Your changes could not be saved.");
    }
  });

  content.addEventListener("click", event => {
    const button = event.target.closest("button[data-recall-grade], button[data-recall-remove], button[data-recall-starter]");
    if (!button) return;
    const {spanish, key, direction} = route();
    const {recallGrade, recallRemove} = button.dataset;
    if (recallRemove && !window.confirm(spanish ? "Remove this phrase from both review directions?" : "Remove this recall card?")) return;
    try {
      const cards = readCards(key);
      if (recallRemove) {
        saveCards(key, cards.filter(card => card.id !== recallRemove));
        render(true);
        content.querySelector("h1").focus();
        notify(spanish ? "Phrase removed." : "Card removed.");
        return;
      }
      if (button.hasAttribute("data-recall-starter")) {
        if (spanish && !cards.length) saveCards(key, starterPhrases.map(([phrase, meaning]) => newPhrase(phrase, meaning)));
      } else {
        const form = button.closest("form");
        const card = cards.find(item => item.id === form.dataset.id);
        const schedule = spanish ? card?.[direction] : card;
        if (schedule && schedule.due === Number(form.dataset.due)) {
          const recalled = recallGrade === "recalled";
          const missed = recallGrade === "missed";
          schedule.due = Date.now() + (recalled ? intervals[schedule.step] * day : missed ? 600_000 : day);
          schedule.step = recalled ? Math.min(schedule.step + 1, intervals.length - 1) : 0;
          saveCards(key, cards);
          notify("Next review " + date.format(schedule.due) + ".");
        }
      }
      render(true);
      (content.querySelector("#recall-prompt") || content.querySelector("h1")).focus();
    } catch {
      notify("Browser storage is unavailable. Your changes could not be saved.");
    }
  });

  return {fromArticle, render};
}
