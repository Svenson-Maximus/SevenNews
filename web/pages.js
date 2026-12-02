/* Data and browser-local preferences for the public Pages edition. */
(() => {
  const profileKey = "sevennews-pages-preferences";
  const sections = {switzerland: 9, world: 11, learn: 8, interests: 14};
  const briefingSize = 42;
  const day = 24 * 60 * 60 * 1000;
  const stopWords = new Set("the and for with from this that der die das den dem ein eine und mit von zum fur sur les une des".split(" "));
  const normalize = value => value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}+]+/gu, " ").trim();
  let edition;

  async function loadEdition() {
    const response = await fetch("briefing.json", {cache: "no-cache"});
    if (!response.ok) throw new Error("The published briefing could not be loaded.");
    edition = await response.json();
  }

  function profile() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(profileKey) || "{}");
    } catch {
      // An isolated browser session can still read the public briefing.
    }
    return {topics: edition.defaultTopics.map(topic => ({...topic})), saved: {}, ratings: {}, library: "", ...saved};
  }

  function saveProfile(value) {
    try {
      localStorage.setItem(profileKey, JSON.stringify(value));
    } catch {
      throw new Error("This browser could not save your preferences.");
    }
  }

  function topicAction(prefs, input) {
    const current = prefs.topics.find(topic => topic.id === input.id);
    if (input.action === "delete") {
      prefs.topics = prefs.topics.filter(topic => topic !== current);
      return;
    }
    const name = input.name.trim().replace(/\s+/g, " ");
    if (!normalize(name)) throw new Error("Enter a topic name.");
    if (prefs.topics.some(topic => topic !== current && normalize(topic.name) === normalize(name))) {
      throw new Error("You already follow that topic.");
    }
    const id = current?.id ?? Math.max(0, ...prefs.topics.map(topic => topic.id)) + 1;
    const topic = {id, name, keywords: input.keywords.trim(), boost: input.boost};
    if (current) Object.assign(current, topic);
    else prefs.topics.push(topic);
  }

  function category(story) {
    const name = story.category.toLowerCase();
    if (name === "switzerland" || name === "world") return name;
    return ["science", "history", "climate"].includes(name) ? "learn" : "interests";
  }

  function spreadSources(stories) {
    const sources = new Map();
    for (const story of stories) {
      if (!sources.has(story.source)) sources.set(story.source, []);
      sources.get(story.source).push(story);
    }
    const spread = [];
    for (const group of sources.values()) {
      group.forEach((story, index) => (spread[index] ??= []).push(story));
    }
    return spread.flat();
  }

  function briefing(articles, instant) {
    const seen = new Set();
    const fresh = [], recent = [];
    for (const story of articles) {
      const age = instant - Date.parse(story.date);
      if (age >= 0 && age <= 7 * day) (age <= day ? fresh : recent).push(story);
    }
    function unique(stories) {
      return stories.filter(story => {
        const title = normalize(story.title);
        if (seen.has(title)) return false;
        seen.add(title);
        return true;
      });
    }
    const remaining = new Map(spreadSources(unique(fresh)).map(story => [story.id, story]));
    const availableFresh = remaining.size;
    const chosen = Object.fromEntries(Object.keys(sections).map(key => [key, []]));
    function pick(key, story) {
      chosen[key].push(story.id);
      remaining.delete(story.id);
    }
    for (const [key, limit] of Object.entries(sections)) {
      const matches = [...remaining.values()].filter(story => category(story) === key || (key === "interests" && story.topics.length));
      matches.slice(0, limit).forEach(story => pick(key, story));
    }
    const leftover = briefingSize - Object.values(chosen).flat().length;
    [...remaining.values()].slice(0, leftover).forEach(story => pick(category(story), story));
    const freshCount = Math.min(availableFresh, briefingSize);
    return {
      sections: chosen,
      freshCount,
      availableFresh,
      earlier: spreadSources(unique(recent)).slice(0, briefingSize - freshCount).map(story => story.id),
      extra: [...remaining.keys()],
    };
  }

  function overview(prefs, stories) {
    const instant = Date.now();
    const topics = prefs.topics.map(topic => ({
      ...topic,
      count: 0,
      terms: [topic.name, ...topic.keywords.split(",")].map(normalize).filter(Boolean),
    }));
    const affinities = new Map();
    for (const story of stories) {
      const prior = affinities.get(story.category) || 0;
      affinities.set(story.category, prior + (prefs.ratings[story.id] || 0) * 2 + Number(Boolean(prefs.saved[story.id])));
    }
    const articles = stories.map(story => {
      const text = " " + normalize([story.title, story.category, ...story.tags, story.summary].join(" ")) + " ";
      const matches = topics.filter(topic => topic.terms.some(term => text.includes(" " + term + " ")))
        .sort((left, right) => right.boost - left.boost);
      matches.forEach(topic => { topic.count++; });
      const boost = matches.slice(0, 4).reduce((weight, topic) => weight + [1, 7, 16][topic.boost - 1], 0);
      const affinity = Math.max(-8, Math.min(8, affinities.get(story.category)));
      const freshness = 30 / (1 + Math.max(0, instant - Date.parse(story.date)) / (3 * day));
      const rating = prefs.ratings[story.id] || 0;
      return {
        ...story, topics: matches.map(topic => topic.id), saved: Boolean(prefs.saved[story.id]), rating,
        score: freshness + boost + affinity + rating * 18,
      };
    }).sort((left, right) => right.score - left.score || right.date.localeCompare(left.date));
    return {
      articles, topics, briefing: briefing(articles, instant), sources: edition.sources, editorial: edition.editorial,
      lastRefresh: edition.lastRefresh, refreshing: false, liveCount: edition.articles.length, library: prefs.library,
    };
  }

  function related(story, stories) {
    const words = title => new Set(normalize(title).split(" ").filter(word => word.length > 2 && !stopWords.has(word)));
    const terms = words(story.title);
    if (terms.size < 4) return [];
    const matches = new Map();
    for (const other of stories) {
      if (other.source === story.source || other.category !== story.category ||
          Math.abs(Date.parse(other.date) - Date.parse(story.date)) > 3 * day) continue;
      const otherTerms = words(other.title);
      const overlap = [...otherTerms].filter(term => terms.has(term)).length;
      const score = overlap / (terms.size + otherTerms.size - overlap);
      if (score >= 0.6 && score > (matches.get(other.source)?.score ?? 0)) {
        matches.set(other.source, {score, other});
      }
    }
    return [...matches.values()].sort((left, right) => right.score - left.score).slice(0, 6).map(item => item.other);
  }

  window.sevenNewsPages = async (url, input) => {
    if (!edition || url === "/api/refresh") await loadEdition();
    if (url === "/api/research") return edition.research || {};
    const prefs = profile();
    const stories = new Map(Object.entries(prefs.saved));
    edition.articles.forEach(story => stories.set(story.id, story));
    if (url === "/api/overview") return overview(prefs, [...stories.values()]);
    if (url.startsWith("/api/article/")) {
      const story = stories.get(url.slice("/api/article/".length));
      if (!story) throw new Error("This story is no longer in the published edition.");
      const mode = story.locked ? "restricted" : story.pdf ? "paper" : story.blocks?.length ? "full"
        : story.summary ? "preview" : "link";
      const reason = mode === "link" ? "Open the publisher’s article or read it in your private edition when available." : "";
      return {...story, mode, blocks: story.blocks || [], pdfSource: story.pdfSource || story.pdf,
        reason, coverage: [], related: related(story, stories.values())};
    }
    if (url === "/api/refresh") return {accepted: true};
    if (url === "/api/topics") topicAction(prefs, input);
    if (url === "/api/feedback") {
      if ("saved" in input) {
        if (input.saved) prefs.saved[input.id] = stories.get(input.id);
        else delete prefs.saved[input.id];
      }
      if ("rating" in input) {
        if (input.rating) prefs.ratings[input.id] = input.rating;
        else delete prefs.ratings[input.id];
      }
    }
    if (url === "/api/library") {
      if (typeof input.url !== "string" || input.url.length > 1000) {
        throw new Error("Enter an HTTPS URL for your university library.");
      }
      const value = input.url.trim();
      let portal;
      if (value) {
        try { portal = new URL(value); } catch {}
        if (portal?.protocol !== "https:" || portal.username || portal.password || portal.port) {
          throw new Error("Enter a public HTTPS URL for your university library.");
        }
      }
      prefs.library = portal?.href || "";
    }
    saveProfile(prefs);
    return {ok: true};
  };
})();
