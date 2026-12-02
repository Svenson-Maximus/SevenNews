"use strict";

const content = document.querySelector("#content");
const reader = document.querySelector("#reader");
const readerContent = document.querySelector("#reader-content");
const searchForm = document.querySelector("#search-form");
const searchInput = document.querySelector("#search-input");
const searchToggle = document.querySelector("#search-toggle");
const toast = document.querySelector("#toast");
const state = {overview: null, editing: null, article: null, pdf: "", query: "", expanded: 0, poll: null, toast: null};
const priorityNames = {1: "Light", 2: "Regular", 3: "More often"};
const learning = new Set(["Science", "History", "Paleontology"]);
const categoryNames = {Technology: "AI & computer science", Climate: "Climate & Environment"};
const sections = [
  {name: "For you", key: "interests"},
  {name: "Switzerland", key: "switzerland", page: "switzerland", topic: "switzerland"},
  {name: "World", key: "world", page: "world", topic: "world"},
  {name: "Learning in the news", key: "learn", page: "learn/news"},
];
const ADDITIONAL_PAGE_SIZE = 24;
const climateSection = {name: "Climate & Environment", page: "climate", topic: "climate"};
const CLIMATE_CHARTS = [
  ["CO₂ emissions per person", "co-emissions-per-capita?tab=chart&country=~CHE~OWID_WRL",
    "Compare annual emissions from fossil fuels and industry in Switzerland with the world average."],
  ["Global temperature change", "temperature-anomaly?tab=chart",
    "See how global temperatures have changed relative to the pre-industrial period."],
  ["Electricity from renewables", "electricity-mix?frequency=annual&metric=share_of_generation&source=renewables&tab=chart&country=~CHE~OWID_WRL",
    "Compare the share of electricity generated from renewable sources in Switzerland and worldwide."],
  ["Forest cover", "forest-area-as-share-of-land-area?tab=chart&country=~CHE~OWID_WRL",
    "Compare changes in the share of land covered by forest in Switzerland and globally."],
  ["Protected land", "terrestrial-protected-areas?tab=chart&country=~CHE~OWID_WRL",
    "Compare how much land is protected in Switzerland and worldwide."],
];
const zurichDay = new Intl.DateTimeFormat("sv-SE", {dateStyle: "short", timeZone: "Europe/Zurich"});
const workouts = [
  "Stretching", "Upper-body strength", "Lower-body strength", "Cardio",
  "Upper-body strength", "Lower-body strength", "Cardio",
];

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function normalized(value) {
  return String(value).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function storyLabel(story) {
  return categoryNames[story.category] || story.category;
}

function formattedDate(value, options = {month: "short", day: "numeric", year: "numeric"}) {
  if (!value) return "";
  const time = value.length === 10 ? new Date(value + "T12:00:00") : new Date(value);
  return Number.isNaN(+time) ? "" : new Intl.DateTimeFormat("en-GB", options).format(time);
}

function view() {
  const [name, parameter] = (location.hash.slice(1) || "today").split("/");
  const pages = ["today", "switzerland", "world", "climate", "learn", "philosophy", "newspaper", "geography", "java", "recall", "topics", "saved", "sources", "topic", "search", "article", "reading"];
  return {name: pages.includes(name) ? name : "today", parameter};
}

async function request(url, body) {
  if (window.sevenNewsPages) return window.sevenNewsPages(url, body);
  const options = body === undefined ? {} : {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(body),
  };
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "The request failed.");
  return payload;
}

function notify(message) {
  clearTimeout(state.toast);
  toast.textContent = message;
  toast.hidden = false;
  state.toast = setTimeout(() => { toast.hidden = true; }, 3200);
}

function safeLink(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) return escapeHTML(parsed.href);
  } catch {
    return "";
  }
  return "";
}

const recall = createRecall({content, escapeHTML, safeLink, notify});
const learn = createLearn({content, escapeHTML, safeLink, recall});
const geography = createGeography({content, escapeHTML, normalized});
const javaPractice = createJavaPractice({content, escapeHTML});
const newspaper = createNewspaper({content, request, escapeHTML, safeLink});

function meta(story) {
  const parts = [story.sourceCredit || story.source, formattedDate(story.date)];
  if (story.kind && story.kind !== "Article") parts.push(story.kind);
  else if (story.starter) parts.push("Briefing note");
  return parts.filter(Boolean).map(escapeHTML).join(" <span aria-hidden='true'>·</span> ");
}

function privateArticleLink(story) {
  return /^[a-f0-9]{24}$/.test(story.id) ? "http://localhost:8080/#article/" + story.id : "";
}

function bookmark(story, text = false) {
  const label = story.saved ? "Remove from saved" : "Save article";
  return '<button class="bookmark ' + (text ? "bookmark-text" : "") + '" type="button" data-action="save" data-id="'
    + story.id + '" aria-label="' + label + '" aria-pressed="' + Boolean(story.saved) + '" title="' + label
    + '"><span class="bookmark-icon" aria-hidden="true"></span>' + (text ? (story.saved ? "Saved" : "Save") : "") + "</button>";
}

function card(story, featured = false) {
  const original = window.sevenNewsPages && safeLink(story.url);
  const direct = original && story.directSource;
  const readable = story.pdf || story.blocks?.length;
  const title = escapeHTML(story.title);
  const storyLink = direct
    ? '<a class="story-title" href="' + original + '">' + title + '</a>'
    : '<button class="story-title" type="button" data-action="read" data-id="' + story.id + '">' + title + '</button>';
  return '<article class="story topic-' + escapeHTML(story.category.toLowerCase()) + (featured ? " story-featured" : "") + '">'
    + '<div class="story-top"><span class="category">' + escapeHTML(storyLabel(story))
    + "</span>" + bookmark(story) + "</div>"
    + '<h' + (featured ? "2" : "3") + '>' + storyLink + '</h' + (featured ? "2" : "3") + '>'
    + (story.summary ? '<p class="story-description' + (direct ? ' story-summary' : '') + '">' + escapeHTML(story.summary) + "</p>" : "")
    + '<p class="story-meta">' + meta(story)
    + (original && !direct && !featured ? ' <span aria-hidden="true">·</span> <a href="' + original
      + '" target="_blank" rel="noopener noreferrer">Source</a>' : "") + "</p>"
    + (featured && !direct ? (original && !readable ? '<a class="button primary" href="' + original + '" target="_blank" rel="noopener noreferrer">Read at source</a>'
      : '<button type="button" class="button primary" data-action="read" data-id="' + story.id + '">'
        + (story.pdf ? "Read paper" : "Read story") + '</button>') : "")
    + "</article>";
}

function voteCard(story) {
  const vote = story.vote;
  if (!vote) return "";
  return '<aside class="vote-card"><p class="eyebrow">Swiss referendum</p><h3>' + escapeHTML(vote.label) + "</h3>"
    + '<div class="vote-line"><strong>' + escapeHTML(vote.yes) + '%</strong><strong>' + escapeHTML(vote.no) + '%</strong></div>'
    + '<meter min="0" max="100" value="' + Number(vote.yes) + '" aria-label="Yes vote percentage"></meter>'
    + '<div class="vote-line vote-label"><span>Yes</span><span>No</span></div>'
    + '<button class="text-button" type="button" data-action="coverage" data-id="' + story.id + '">Compare coverage</button></aside>';
}

function storyList(stories, empty = "No stories in this section yet.") {
  if (stories.length === 0) return '<p class="empty">' + escapeHTML(empty) + "</p>";
  return '<div class="story-grid">' + stories.map(story => card(story)).join("") + "</div>";
}

function topicSidebar(topics) {
  return '<aside class="topic-sidebar"><div class="section-heading"><h2>Your topics</h2>'
    + '<a class="text-button" href="#topics">Manage</a></div>'
    + (topics.length ? '<ul>' + topics.slice(0, 5).map(topic =>
      '<li><a href="#topic/' + topic.id + '">' + escapeHTML(topic.name) + '</a><span>'
      + escapeHTML(priorityNames[topic.boost]) + "</span></li>").join("") + "</ul>"
      : '<p class="empty">Add a topic to see more stories about it.</p>')
    + '<a class="button secondary" href="#topics">Add a topic</a></aside>';
}

function briefingSection(section, stories) {
  if (!stories.length) return "";
  return '<section class="briefing-section' + (section.topic ? " topic-" + section.topic : "") + '">'
    + '<div class="section-heading"><h2>' + section.name + "</h2>"
    + (section.page ? '<a class="text-button" href="#' + section.page + '">View all</a>' : "")
    + "</div>" + storyList(stories) + "</section>";
}

function climateStories(articles, days = 21, now = Date.now()) {
  return articles.filter(story => {
    const age = now - Date.parse(story.date);
    return story.climateRegion && !story.starter && age >= 0 && age <= days * 86_400_000;
  }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

function climateChart(now = new Date()) {
  const monday = Date.UTC(2026, 10, 30);
  const week = Math.floor((Date.parse(zurichDay.format(now)) - monday) / 604_800_000);
  return CLIMATE_CHARTS[((week % CLIMATE_CHARTS.length) + CLIMATE_CHARTS.length) % CLIMATE_CHARTS.length];
}

function climatePage(articles) {
  const stories = climateStories(articles);
  const [title, path, caption] = climateChart();
  const chartURL = escapeHTML("https://ourworldindata.org/grapher/" + path);
  const news = (region, heading) => '<section class="climate-' + region + '">'
    + '<div class="section-heading"><h2>' + heading + '</h2></div>'
    + storyList(stories.filter(story => story.climateRegion === region), "No recent stories in this region.")
    + '</section>';
  return '<div class="page-intro topic-climate"><div><h1 tabindex="-1">Climate &amp; Environment</h1></div></div>'
    + '<div class="climate-layout topic-climate">'
    + '<section class="climate-chart" aria-labelledby="climate-chart-heading">'
    + '<div class="section-heading"><h2 id="climate-chart-heading">Chart of the week</h2></div>'
    + '<h3>' + escapeHTML(title) + '</h3><p>' + escapeHTML(caption) + '</p>'
    + '<iframe src="' + chartURL + '" title="' + escapeHTML(title + " — Our World in Data")
    + '" loading="lazy" referrerpolicy="no-referrer" allow="web-share; clipboard-write"></iframe>'
    + '<a class="text-button" href="' + chartURL + '" target="_blank" rel="noopener noreferrer">Open chart at Our World in Data</a>'
    + '</section>' + news("switzerland", "Switzerland") + news("global", "Around the world") + '</div>';
}

function today(overview) {
  const articles = overview.articles;
  const briefing = overview.briefing;
  const byId = new Map(articles.map(story => [story.id, story]));
  const climate = climateStories(articles, 7).find(story => story.rating >= 0 && !story.locked);
  if (climate) byId.delete(climate.id);
  const selected = new Set(Object.values(briefing.sections).flat());
  const included = articles.filter(story => selected.has(story.id) && byId.has(story.id));
  const lead = (overview.liveCount ? briefing.sections.interests.map(id => byId.get(id)).find(story => story?.kind === "Article")
    : included.find(story => story.vote)) || included[0];
  const earlier = briefing.earlier.map(id => byId.get(id)).filter(Boolean);
  const extraIds = briefing.extra.filter(id => byId.has(id));
  const extra = extraIds.slice(0, state.expanded).map(id => byId.get(id));
  const left = extraIds.length - extra.length;
  const updated = overview.sources.some(source => source.count > 0);
  const status = window.sevenNewsPages ? "Scheduled"
    : overview.liveCount ? (updated ? "Live feeds" : "Cached feeds") : "Starter edition";
  const hero = lead ? '<div class="lead">' + card(lead, true) + voteCard(lead) + "</div>" : "";
  const moreButton = left ? '<div class="briefing-more"><button type="button" class="button secondary" data-action="more-stories">'
    + "Show " + Math.min(left, ADDITIONAL_PAGE_SIZE) + " more " + (left === 1 ? "story" : "stories") + "</button></div>" : "";
  return '<div class="page-intro today-intro"><div><h1>Your briefing</h1>'
    + '</div><nav class="edition-links" aria-label="Edition utilities"><a href="#sources">' + status + '</a>'
    + (window.sevenNewsPages ? '<a href="#reading">In-page reading</a>' : "")
    + '<a href="#newspaper" aria-label="Print edition">Print</a></nav></div>'
    + newspaper.lead(overview.editorial)
    + '<aside class="workout-today"><strong>Today’s workout</strong><span id="workout-today">'
    + workouts[new Date().getDay()] + '</span></aside>'
    + '<a class="geography-link topic-geography" href="#geography"><strong>Daily geography</strong>'
    + '<span>Find the country, name its capital, and estimate its population</span><span aria-hidden="true">→</span></a>'
    + '<div class="front-layout"><div class="front-main">' + hero
    + sections.map(section => briefingSection(section,
      briefing.sections[section.key].filter(id => id !== lead?.id).map(id => byId.get(id)).filter(Boolean))).join("")
    + briefingSection(climateSection, climate ? [climate] : [])
    + briefingSection({name: "Earlier this week"}, earlier)
    + '<div id="briefing-extra">' + briefingSection({name: "More from the past 24 hours"}, extra) + "</div>"
    + moreButton
    + (!lead && !earlier.length && !climate ? '<p class="empty">No recent stories yet. Refresh to check the feeds.</p>' : "")
    + '<section id="daily-reads"></section></div>' + topicSidebar(overview.topics) + "</div>";
}

function topicPage(overview) {
  const topic = overview.topics.find(item => item.id === state.editing);
  const editing = Boolean(topic);
  return '<div class="page-intro"><div><h1>Topics</h1>'
    + '<p>Follow the subjects you want to see more often.'
    + (window.sevenNewsPages ? " Your preferences are stored in this browser." : "")
    + '</p></div></div><div class="settings-layout">'
    + '<section class="settings-list"><div class="section-heading"><h2>Following</h2></div>'
    + (overview.topics.length ? '<ul class="followed">' + overview.topics.map(item =>
      '<li><div><a class="followed-title" href="#topic/' + item.id + '">' + escapeHTML(item.name) + "</a>"
      + '<p class="topic-meta">' + item.count + (item.count === 1 ? " story" : " stories") + " · "
      + escapeHTML(priorityNames[item.boost]) + "</p></div>"
      + '<button class="button secondary" type="button" data-action="edit-topic" data-id="' + item.id
      + '" aria-label="Edit ' + escapeHTML(item.name) + '">Edit</button></li>').join("") + "</ul>"
      : '<p class="empty">You haven’t added any topics yet.</p>')
    + '</section><section class="topic-panel"><h2>' + (editing ? "Edit topic" : "Add a topic")
    + '</h2><form id="topic-form"><label for="topic-name">Topic name</label>'
    + '<input id="topic-name" name="name" maxlength="64" required placeholder="e.g. Robotics" value="' + escapeHTML(topic?.name) + '">'
    + '<label for="topic-keywords">Related words <span>optional</span></label>'
    + '<input id="topic-keywords" name="keywords" maxlength="320" aria-describedby="keyword-help" placeholder="e.g. robot, robotics, Robotik" value="'
    + escapeHTML(topic?.keywords) + '"><p class="field-hint" id="keyword-help">Separate terms with commas. You can include translations.</p>'
    + '<label for="topic-priority">Priority</label><select id="topic-priority" name="boost">'
    + Object.entries(priorityNames).map(([level, name]) => '<option value="' + level + '"'
      + (Number(level) === (topic?.boost || 2) ? " selected" : "") + ">" + name + "</option>").join("")
    + '</select><p id="form-status" class="form-status" role="alert" hidden></p><div class="topic-form-actions">'
    + '<button class="button primary" type="submit">' + (editing ? "Save changes" : "Add topic") + "</button>"
    + (editing ? '<button class="quiet" type="button" data-action="cancel-topic">Cancel</button>'
      + '<button class="text-button danger" type="button" data-action="delete-topic" data-id="' + topic.id + '">Remove topic</button>' : "")
    + "</div></form></section></div>";
}

function sourcesPage(overview) {
  const count = overview.sources.filter(source => source.count > 0).length;
  const status = overview.lastRefresh
    ? count + " of " + overview.sources.length + " feeds delivered stories on the last refresh."
    : "Feeds will refresh in the background.";
  const updated = window.sevenNewsPages && overview.lastRefresh
    ? " Edition published " + formattedDate(overview.lastRefresh, {
      day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
    }) + "." : "";
  const cadence = window.sevenNewsPages ? "GitHub Pages is scheduled to rebuild the edition every two hours."
    : "The private reader checks feeds every 30 minutes.";
  const library = safeLink(overview.library);
  return '<div class="page-intro"><div><h1>Feed sources</h1><p>' + escapeHTML(cadence + " " + status + updated)
    + '</p></div></div><div class="settings-layout sources-layout">'
    + '<ul class="source-list">' + overview.sources.map(source =>
      '<li><div><strong>' + escapeHTML(source.name) + '</strong><p class="topic-meta">' + escapeHTML(source.category) + " · "
      + escapeHTML(source.language.toUpperCase()) + '</p></div><span class="' + (source.error ? "muted" : "") + '">'
      + escapeHTML(source.error || (source.count === undefined ? "Waiting" : source.count + " articles")) + "</span></li>").join("")
    + '</ul><section class="topic-panel" id="university-access"><h2 tabindex="-1">University access</h2><form id="library-form">'
    + '<label for="library-url">University library URL</label><input type="url" id="library-url" name="url" maxlength="1000"'
    + ' placeholder="https://…" aria-describedby="library-hint" value="' + escapeHTML(overview.library) + '">'
    + '<p class="field-hint" id="library-hint">Save your library’s access page. Sign in there with your university account '
    + 'or Switch edu-ID. An active session can be reused in the same browser.</p>'
    + '<div class="topic-form-actions"><button class="button primary" type="submit">Save library link</button>'
    + (library ? '<a class="button secondary" href="' + library + '" target="_blank" rel="noopener noreferrer">Open library</a>' : "")
    + '</div>'
    + '</form></section></div>';
}

function listPage(title, stories, description, empty) {
  return '<div class="page-intro"><div><h1>' + escapeHTML(title) + "</h1>"
    + (description ? "<p>" + escapeHTML(description) + "</p>" : "")
    + "</div></div>" + storyList(stories, empty);
}

function updateDate() {
  const dateNow = new Date();
  const date = document.querySelector("#masthead-date");
  date.dateTime = [dateNow.getFullYear(), dateNow.getMonth() + 1, dateNow.getDate()]
    .map(value => String(value).padStart(2, "0")).join("-");
  date.textContent = formattedDate(date.dateTime, {weekday: "short", month: "short", day: "numeric"});
  const workout = document.querySelector("#workout-today");
  if (workout) {
    workout.textContent = workouts[dateNow.getDay()];
    learn.renderDaily(state.overview?.editorial?.readingPools, dateNow);
  }
  learn.refreshWeek(dateNow);
}

function render() {
  const current = view();
  const overview = state.overview;
  const library = current.name === "learn" && current.parameter !== "news";
  updateDate();
  if (current.name !== "geography") geography.leave();
  if (current.name !== "java") javaPractice.leave();
  if (!overview && !["recall", "geography", "java", "philosophy"].includes(current.name) && !library) return;
  document.querySelectorAll("[data-view]").forEach(link => {
    const selected = link.dataset.view === current.name || (current.name === "topic" && link.dataset.view === "topics")
      || (current.name === "philosophy" && link.dataset.view === "learn");
    if (selected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (current.name === "recall") {
    recall.render();
    return;
  }
  if (current.name === "geography") {
    geography.render();
    return;
  }
  if (current.name === "java") {
    javaPractice.render(current.parameter);
    return;
  }
  if (current.name === "article") {
    if (!/^[a-f0-9]{24}$/.test(current.parameter)) {
      content.innerHTML = '<p class="empty">Invalid article link.</p><a href="#today">Back to today’s briefing</a>';
      return;
    }
    if (!content.querySelector(".article-entry")) {
      content.innerHTML = '<div class="article-entry"><a href="#today">Back to today’s briefing</a></div>';
    }
    if (state.article?.id !== current.parameter) openStory(current.parameter);
    return;
  }
  if (current.name === "reading") {
    const stories = overview.articles.filter(story => story.pdf || story.blocks?.length);
    content.innerHTML = listPage("In-page reading", stories, "Full articles and papers available in this edition.");
    return;
  }
  if (current.name === "newspaper") {
    newspaper.render(overview.editorial);
    return;
  }
  if (current.name === "philosophy") {
    newspaper.philosophy(overview.editorial);
    return;
  }
  if (library) {
    learn.render(overview?.topics || []);
    return;
  }
  const articles = overview.articles;
  if (current.name === "today") {
    content.innerHTML = today(overview);
    learn.renderDaily(overview.editorial?.readingPools);
  }
  if (current.name === "topics") content.innerHTML = topicPage(overview);
  if (current.name === "sources") content.innerHTML = sourcesPage(overview);
  if (current.name === "switzerland") content.innerHTML = listPage("Switzerland", articles.filter(story => story.category === "Switzerland"));
  if (current.name === "world") content.innerHTML = listPage("World", articles.filter(story => story.category === "World"));
  if (current.name === "climate") content.innerHTML = climatePage(articles);
  if (current.name === "learn") {
    content.innerHTML = '<p class="learn-back"><a href="#learn">← Learning library</a></p>'
      + listPage("Learning in the news", articles.filter(story => learning.has(story.category)), "Recent science, paleontology, and history stories.");
  }
  if (current.name === "saved") content.innerHTML = listPage("Saved", articles.filter(story => story.saved), "", "Stories you save will appear here.");
  if (current.name === "topic") {
    const topic = overview.topics.find(item => String(item.id) === current.parameter);
    content.innerHTML = topic
      ? listPage(topic.name, articles.filter(story => story.topics.includes(topic.id)),
        priorityNames[topic.boost] + " · " + topic.count + (topic.count === 1 ? " matching story" : " matching stories"),
        "No matches yet. Edit the topic to add related terms or translations.")
      : listPage("Topic unavailable", [], "", "Choose a topic from the Topics page.");
  }
  if (current.name === "search") {
    const words = normalized(state.query).split(/\s+/).filter(Boolean);
    const matches = words.length ? articles.filter(story => {
      const text = normalized([story.title, story.source, story.summary, ...story.tags].join(" "));
      return words.every(word => text.includes(word));
    }) : [];
    content.innerHTML = listPage("Search", matches, state.query ? "Results for “" + state.query + "”" : "",
      state.query ? "No matching stories." : "Enter a word or a phrase to search your briefing.");
  }
}

async function sync({preserveForm = false} = {}) {
  clearTimeout(state.poll);
  state.overview = await request("/api/overview");
  const button = document.querySelector(".refresh-toggle");
  button.disabled = state.overview.refreshing;
  button.lastElementChild.textContent = state.overview.refreshing ? "Refreshing" : "Refresh";
  const focusedForm = document.activeElement?.closest("#topic-form, #library-form");
  if (!(preserveForm && focusedForm)) render();
  if (state.overview.refreshing) {
    state.poll = setTimeout(() => sync({preserveForm: true}).catch(error => notify(error.message)), 1800);
  }
}

function renderReader(story) {
  const sourceURL = safeLink(story.url);
  const pdfSource = safeLink(story.pdfSource);
  const license = safeLink(story.license);
  const byline = story.author && (story.source === "Our World in Data" && sourceURL && license
    ? '<a href="' + sourceURL + '" target="_blank" rel="noopener noreferrer">Originally published</a> by '
      + escapeHTML(story.author) + ' at Our World in Data. Republished here under a <a href="' + license + '">Creative Commons license</a>.'
    : 'By ' + escapeHTML(story.author) + (license ? ' · <a href="' + license + '">CC BY 4.0</a>' : ""));
  const current = state.overview.articles.find(item => item.id === story.id) || story;
  const blocks = story.blocks.map(block => {
    const tag = {p: "p", h2: "h2", h3: "h3", code: "pre", bullet: "p", quote: "blockquote"}[block.type] || "p";
    return "<" + tag + (block.type === "bullet" ? ' class="bullet"' : "") + ">"
      + escapeHTML(block.text) + "</" + tag + ">";
  }).join("");
  const library = story.mode === "restricted" || (story.mode === "preview" && story.kind !== "Article");
  const libraryURL = library && safeLink(state.overview.library);
  const modes = {full: "Full article", briefing: "Starter briefing", paper: "Open paper",
    restricted: "Subscription required", preview: "Article preview", link: "Publisher article"};
  const privateURL = window.sevenNewsPages && ["link", "preview"].includes(story.mode) && privateArticleLink(story);
  const coverage = story.coverage.map(item => {
    const url = safeLink(item.url);
    return url ? '<li><span>' + escapeHTML(item.source) + '</span><a href="' + url + '" target="_blank" rel="noopener noreferrer">'
      + escapeHTML(item.label) + "</a></li>" : "";
  }).join("");
  const related = story.related.map(item => {
    const url = item.directSource && safeLink(item.url);
    const title = escapeHTML(item.title);
    const link = url ? '<a href="' + url + '">' + title + '</a>'
      : '<button class="text-button" type="button" data-action="read" data-id="' + item.id + '">' + title + '</button>';
    return '<li><span>' + escapeHTML(item.sourceCredit || item.source) + '</span>' + link + '</li>';
  }).join("");
  readerContent.innerHTML = '<div class="reader-category topic-' + escapeHTML(story.category.toLowerCase()) + '"><span class="category">'
    + escapeHTML(storyLabel(story)) + "</span>" + (modes[story.mode] ? '<span class="label">' + modes[story.mode] + "</span>" : "")
    + '</div><h1 id="reader-title">' + escapeHTML(story.title) + '</h1><p class="story-meta">' + meta(story) + "</p>"
    + (byline ? '<p class="reader-note">' + byline + '</p>' : "")
    + '<div class="reader-actions">' + bookmark(current, true)
    + '<button type="button" class="button secondary" data-action="rate" data-rating="1" aria-pressed="' + (current.rating === 1)
    + '">More like this</button><button type="button" class="button secondary" data-action="rate" data-rating="-1" aria-pressed="'
    + (current.rating === -1) + '">Less like this</button>'
    + (blocks || story.summary ? '<button type="button" class="button secondary" data-action="recall-article">Practice recall</button>' : "")
    + '</div>'
    + '<div class="reader-text">' + (story.summary && story.mode !== "full"
      ? (story.mode === "paper" || pdfSource ? "<h2>Abstract</h2>" : "") + "<p class='reader-lede'>" + escapeHTML(story.summary) + "</p>" : "")
    + blocks + (story.reason ? '<p class="reader-note">' + escapeHTML(story.reason) + "</p>" : "") + "</div>"
    + (story.pdf || pdfSource ? '<div class="paper-box"><div class="reader-actions">'
      + (story.pdf ? '<button type="button" class="button primary" data-action="show-pdf">Read the PDF</button>' : "")
      + (pdfSource ? ' <a class="button secondary" href="' + pdfSource + '" target="_blank" rel="noopener noreferrer">Open PDF at source</a>' : "") + '</div>'
      + '<p class="reader-note" id="paper-status" role="status"></p></div>' : "")
    + (libraryURL ? '<p><a class="button secondary" href="' + libraryURL + '" target="_blank" rel="noopener noreferrer">Open university library</a></p>'
      + '<p class="reader-note">Search the library for the title or DOI.</p>'
      : library ? '<p><button class="button secondary" type="button" data-action="library-setup">Set up university access</button></p>' : "")
    + (sourceURL ? '<p class="reader-source"><a '
      + (window.sevenNewsPages ? 'class="button primary" ' : "") + 'href="' + sourceURL
      + '" target="_blank" rel="noopener noreferrer">' + (window.sevenNewsPages ? "Read at source" : "Original source") + "</a>"
      + (privateURL ? '<a class="button secondary" href="' + privateURL
        + '" target="_blank" rel="noopener noreferrer">Open private reader on this computer</a>' : "") + "</p>" : "")
    + (coverage || related ? '<section class="coverage" id="coverage"><h2>Compare coverage</h2><ul>' + coverage + related + "</ul></section>" : "");
}

async function openStory(id, coverage = false) {
  if (state.pdf) {
    URL.revokeObjectURL(state.pdf);
    state.pdf = "";
  }
  state.article = {id};
  if (!reader.open) reader.showModal();
  reader.scrollTop = 0;
  readerContent.innerHTML = '<p class="empty" id="reader-title">Opening story…</p>';
  try {
    const story = await request("/api/article/" + id);
    if (state.article?.id !== id || !reader.open) return;
    state.article = story;
    renderReader(story);
    if (coverage) document.querySelector("#coverage")?.scrollIntoView();
  } catch (error) {
    if (state.article?.id !== id) return;
    readerContent.innerHTML = '<p class="empty" id="reader-title">' + escapeHTML(error.message) + "</p>";
  }
}

async function feedback(id, update) {
  await request("/api/feedback", {id, ...update});
  await sync({preserveForm: true});
  const story = state.article;
  if (reader.open && story?.id === id && story.blocks) {
    const current = state.overview.articles.find(item => item.id === id);
    const save = readerContent.querySelector("[data-action=save]");
    save.outerHTML = bookmark(current, true);
    readerContent.querySelectorAll("[data-action=rate]").forEach(button => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.rating) === current.rating));
    });
  }
}

function showSearch(open) {
  searchForm.hidden = !open;
  searchToggle.setAttribute("aria-expanded", String(open));
  if (open) searchInput.focus();
  else searchToggle.focus();
}

document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  content.focus();
});
searchToggle.addEventListener("click", () => showSearch(searchForm.hidden));
document.querySelector("#close-search").addEventListener("click", () => showSearch(false));
searchForm.addEventListener("submit", event => {
  event.preventDefault();
  state.query = searchInput.value.trim();
  if (view().name === "search") render();
  else location.hash = "search";
});

window.addEventListener("hashchange", () => {
  state.editing = null;
  render();
  if (["recall", "learn", "climate", "geography", "java", "philosophy"].includes(view().name)) content.querySelector("h1")?.focus({preventScroll: true});
  window.scrollTo(0, 0);
  if (location.hash === "#sources/university") content.querySelector("#university-access h2")?.focus();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateDate();
});
window.setInterval(() => {
  if (!document.hidden) updateDate();
}, 60_000);

reader.addEventListener("close", () => {
  state.article = null;
  if (state.pdf) URL.revokeObjectURL(state.pdf);
  state.pdf = "";
  if (view().name === "article") location.hash = "today";
});
reader.addEventListener("click", event => {
  if (event.target === reader) {
    const rect = reader.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
      reader.close();
    }
  }
});

document.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button || !state.overview) return;
  const {action, id} = button.dataset;
  try {
    if (action === "read" || action === "coverage") await openStory(id, action === "coverage");
    if (action === "close-reader") reader.close();
    if (action === "library-setup") {
      reader.close();
      if (location.hash === "#sources/university") content.querySelector("#university-access h2")?.focus();
      else location.hash = "sources/university";
    }
    if (action === "recall-article" && state.article) {
      recall.fromArticle(state.article);
      reader.close();
    }
    if (action === "save") {
      const current = state.overview.articles.find(story => story.id === id);
      if (!current) return;
      await feedback(id, {saved: !current.saved});
      notify(current.saved ? "Removed from saved." : "Story saved.");
    }
    if (action === "rate") {
      const current = state.overview.articles.find(story => story.id === state.article?.id);
      if (!current) return;
      const rating = Number(button.dataset.rating);
      await feedback(current.id, {rating: current.rating === rating ? 0 : rating});
      notify("Preferences updated.");
    }
    if (action === "refresh") {
      await request("/api/refresh", {});
      await sync({preserveForm: true});
      if (window.sevenNewsPages) notify("Loaded the latest published edition.");
    }
    if (action === "more-stories") {
      const firstNew = state.expanded;
      state.expanded += ADDITIONAL_PAGE_SIZE;
      render();
      document.querySelectorAll("#briefing-extra .story-title")[firstNew]?.focus();
    }
    if (action === "edit-topic" || action === "cancel-topic") {
      state.editing = action === "edit-topic" ? Number(id) : null;
      render();
      document.querySelector("#topic-name")?.focus();
    }
    if (action === "delete-topic") {
      await request("/api/topics", {action: "delete", id: Number(id)});
      state.editing = null;
      await sync();
      notify("Topic removed.");
    }
    if (action === "show-pdf" && state.article?.pdf) {
      const story = state.article;
      button.closest(".paper-box").querySelector("#paper-status").textContent = "";
      button.disabled = true;
      button.textContent = "Loading PDF";
      const response = await fetch(story.pdf);
      if (!response.ok || !response.headers.get("Content-Type")?.toLowerCase().startsWith("application/pdf")) {
        throw new Error("The PDF could not be loaded from the source.");
      }
      const blob = URL.createObjectURL(await response.blob());
      if (state.article !== story || !reader.open) {
        URL.revokeObjectURL(blob);
        return;
      }
      const link = document.createElement("a");
      link.className = "button secondary";
      link.href = blob;
      link.download = "paper.pdf";
      link.textContent = "Download PDF";
      const frame = document.createElement("iframe");
      frame.className = "paper-frame";
      frame.title = story.title;
      frame.src = blob;
      const box = button.closest(".paper-box");
      button.replaceWith(link);
      box.append(frame);
      state.pdf = blob;
    }
  } catch (error) {
    if (action === "show-pdf") {
      button.disabled = false;
      button.textContent = "Read the PDF";
      const status = button.closest(".paper-box")?.querySelector("#paper-status");
      if (status) status.textContent = error.message;
      return;
    }
    notify(error.message);
  }
});

document.addEventListener("submit", async event => {
  if (event.target.id === "library-form") {
    event.preventDefault();
    try {
      await request("/api/library", {url: new FormData(event.target).get("url")});
      await sync();
      notify("Library link saved.");
    } catch (error) {
      notify(error.message);
    }
    return;
  }
  if (event.target.id !== "topic-form") return;
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const editing = state.editing;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await request("/api/topics", {
      action: editing ? "update" : "add", id: editing,
      name: values.get("name"), keywords: values.get("keywords"), boost: Number(values.get("boost")),
    });
    state.editing = null;
    await sync();
    notify(editing ? "Topic updated." : "Topic added.");
    document.querySelector("#topic-name")?.focus();
  } catch (error) {
    const status = form.querySelector("#form-status");
    status.textContent = error.message;
    status.hidden = false;
    button.disabled = false;
  }
});

render();
sync().catch(error => {
  const {name, parameter} = view();
  if (!["recall", "geography", "philosophy"].includes(name) && (name !== "learn" || parameter === "news")) {
    content.innerHTML = '<p class="empty">' + escapeHTML(error.message || "The edition could not load.") + "</p>";
  }
});
