"use strict";

function createGeography({content, escapeHTML, normalized}) {
  const key = "sevennews.geography.v1";
  const views = {
    World: [-180, -57, 180, 84],
    Europe: [-27, 33, 45, 73],
    Africa: [-25, -38, 56, 39],
    Asia: [25, -11, 152, 62],
    "North America": [-170, 5, -47, 79],
    "South America": [-85, -57, -31, 15],
    Oceania: [108, -53, 180, 7],
  };
  const dateLabel = new Intl.DateTimeFormat("en-GB", {weekday: "long", day: "numeric", month: "long"});
  const number = new Intl.NumberFormat("en-GB");
  let dataset;
  let observer;
  let themeListener;
  let rollover;

  function leave() {
    observer?.disconnect();
    themeListener?.abort();
    clearTimeout(rollover);
  }

  function populationGuess(value) {
    const compact = value.trim().toLowerCase().replace(/[\s'’]/g, "");
    if (/^[1-9]\d{1,2}(?:[,.]\d{3})+$/.test(compact) || /^\d{1,3}(?:[,.]\d{3}){2,}$/.test(compact)) {
      return Number(compact.replace(/[,.]/g, ""));
    }
    const match = /^(\d+(?:[.,]\d+)?|[.,]\d+)(m|million)?$/.exec(compact);
    if (!match) return NaN;
    const amount = Number(match[1].replace(",", "."));
    return match[2] || amount <= 10_000 ? Math.round(amount * 1_000_000) : amount;
  }

  function cityKey(city) {
    return normalized(city).replace(/[^a-z0-9]/g, "");
  }

  function getResult(day, code) {
    try {
      const result = JSON.parse(localStorage.getItem(key));
      return result?.day === day && result.code === code ? result : null;
    } catch {
      return null;
    }
  }

  function mapPaths(features) {
    return features.map(([code, name, polygons]) => {
      const path = new Path2D();
      for (const polygon of polygons) {
        for (const ring of polygon) {
          path.moveTo(ring[0][0], -ring[0][1]);
          for (const [longitude, latitude] of ring.slice(1)) path.lineTo(longitude, -latitude);
          path.closePath();
        }
      }
      return {code, name, path};
    });
  }

  function activate(root, data, day, country) {
    root.querySelector("#geography-content").innerHTML = `<div class="geo-question">
      <h2>${escapeHTML(country.name)}</h2>
      <p>Find it on the map, then name its capital and estimate its population.</p>
      <div class="geo-tools">
        <label for="geo-view">Map view</label><select id="geo-view">
          ${Object.keys(views).map(name => `<option>${name}</option>`).join("")}
        </select>
      </div>
      <canvas id="geo-map" aria-label="Unlabelled map with country boundaries"></canvas>
      <div class="geo-map-actions">
        <p id="geo-map-status" class="field-hint" aria-live="polite">Tap a country to mark your guess.</p>
        <button type="button" id="geo-skip" class="text-button">Skip map</button>
      </div>
      <form id="geo-quiz">
        <div class="geo-fields">
          <div><label for="geo-capital">Capital or seat of government</label>
            <input id="geo-capital" name="capital" maxlength="100" autocomplete="off" spellcheck="false" required></div>
          <div><label for="geo-population">Population estimate</label>
            <input id="geo-population" name="population" inputmode="decimal" maxlength="24" autocomplete="off"
              placeholder="e.g. 7.5 million" aria-describedby="geo-population-hint" required>
            <p class="field-hint" id="geo-population-hint">Enter millions or a whole count. Within 10% counts as correct.</p></div>
        </div>
        <p class="form-status" id="geo-error" role="status" hidden></p>
        <button class="button primary" type="submit">Check answers</button>
      </form>
      <section id="geo-result" class="geo-result" aria-label="Geography results" hidden></section>
      <p class="reader-note geo-credit">Map by <a href="https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/"
        target="_blank" rel="noopener noreferrer">Natural Earth</a>.
        ${data.year} population estimates from <a href="https://data.worldbank.org/indicator/SP.POP.TOTL"
        target="_blank" rel="noopener noreferrer">World Bank data</a>
        (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).</p>
    </div>`;
    const map = root.querySelector("#geo-map");
    const context = map.getContext("2d");
    const view = root.querySelector("#geo-view");
    const status = root.querySelector("#geo-map-status");
    const skip = root.querySelector("#geo-skip");
    const form = root.querySelector("#geo-quiz");
    const error = root.querySelector("#geo-error");
    const results = root.querySelector("#geo-result");
    const features = mapPaths(data.map);
    let result = getResult(day, country.code);
    let selected = result?.selected || "";
    let skipped = false;
    let transform;

    function draw() {
      const {width, height} = map.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      map.width = Math.round(width * ratio);
      map.height = Math.round(height * ratio);
      const [west, south, east, north] = views[view.value];
      const scale = Math.min((map.width - 12 * ratio) / (east - west), (map.height - 12 * ratio) / (north - south));
      const x = map.width / 2 - (east + west) / 2 * scale;
      const y = map.height / 2 + (north + south) / 2 * scale;
      transform = {scale, x, y};
      const style = getComputedStyle(map);
      const color = name => style.getPropertyValue("--map-" + name).trim();
      context.fillStyle = color("water");
      context.fillRect(0, 0, map.width, map.height);
      context.setTransform(scale, 0, 0, scale, x, y);
      context.lineWidth = ratio / scale;
      context.strokeStyle = color("border");
      for (const feature of features) {
        context.fillStyle = result && feature.code === country.code ? color("answer")
          : feature.code === selected ? color("guess") : color("land");
        context.fill(feature.path, "evenodd");
        context.stroke(feature.path);
      }
      context.resetTransform();
    }

    function showResult(focus) {
      const matched = result.selected === country.code;
      const capitalCorrect = [country.capital, ...country.aliases].some(city => cityKey(city) === cityKey(result.capital));
      const close = Math.abs(result.population - country.population) <= country.population * .1;
      const mapGuess = features.find(feature => feature.code === result.selected)?.name;
      const mapFeedback = matched ? "Country located correctly." : mapGuess ? "You picked " + mapGuess + "." : "Map question skipped.";
      const capital = country.capital + (country.code === "CHE" ? " (federal city)" : "");
      results.innerHTML = `<h3 tabindex="-1">Your results</h3><ul>
        <li><strong>Map.</strong> ${escapeHTML(mapFeedback)} ${escapeHTML(country.name)} is highlighted.</li>
        <li><strong>Capital.</strong> ${escapeHTML(capital)}. ${capitalCorrect ? "Correct." : "You entered " + escapeHTML(result.capital) + "."}</li>
        <li><strong>Population.</strong> ${number.format(country.population)} people in ${data.year}.
          Your estimate of ${number.format(result.population)} was ${close ? "within 10%" : "more than 10% off"}.</li></ul>`;
      form.hidden = true;
      results.hidden = false;
      skip.hidden = true;
      status.textContent = "The answer country is highlighted in green.";
      view.value = Object.hasOwn(views, country.region) ? country.region : "World";
      draw();
      if (focus) results.querySelector("h3").focus();
    }

    map.addEventListener("click", event => {
      if (result || !transform) return;
      const box = map.getBoundingClientRect();
      const {scale, x, y} = transform;
      const longitude = ((event.clientX - box.left) * map.width / box.width - x) / scale;
      const latitude = ((event.clientY - box.top) * map.height / box.height - y) / scale;
      const place = features.find(feature => context.isPointInPath(feature.path, longitude, latitude, "evenodd"));
      if (!place) {
        if (!selected && !skipped) status.textContent = "Choose a land area to mark your guess.";
        return;
      }
      selected = place.code;
      skipped = false;
      error.hidden = true;
      status.textContent = "Location selected. Tap another country to change it.";
      draw();
    });
    view.addEventListener("change", draw);
    skip.addEventListener("click", () => {
      selected = "";
      skipped = true;
      error.hidden = true;
      status.textContent = "Map skipped. You can still tap a country.";
      draw();
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const fields = new FormData(form);
      const capital = fields.get("capital").trim();
      const population = populationGuess(fields.get("population"));
      const message = !selected && !skipped ? "Pick a country or skip the map."
        : !cityKey(capital) ? "Enter the name of the capital."
        : !Number.isFinite(population) || population <= 0 ? "Enter a population estimate in millions or as a whole count." : "";
      error.hidden = !message;
      error.textContent = message;
      if (message) return;
      result = {day, code: country.code, selected, capital, population};
      try {
        localStorage.setItem(key, JSON.stringify(result));
      } catch {}
      showResult(true);
    });
    themeListener = new AbortController();
    window.addEventListener("sevennews-theme", draw, {signal: themeListener.signal});
    observer = new ResizeObserver(draw);
    observer.observe(map);
    if (result) showResult(false);
    else draw();
  }

  async function render(force = false) {
    const date = new Date();
    const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
    if (!force && content.firstElementChild?.dataset.geographyDay === String(day)) return;
    leave();
    content.innerHTML = `<div class="geo-page topic-geography" data-geography-day="${day}">
      <div class="page-intro"><div><p class="eyebrow">${dateLabel.format(date)}</p>
        <h1 tabindex="-1">Daily geography</h1></div></div>
      <div id="geography-content"><p class="empty" role="status">Loading the map…</p></div></div>`;
    const root = content.firstElementChild;
    const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    rollover = setTimeout(() => { if (root.isConnected) render(); }, midnight - date + 100);
    try {
      if (!dataset) {
        const response = await fetch("geography-data.json");
        if (!response.ok) throw new Error("Map data unavailable");
        dataset = await response.json();
      }
      if (root.isConnected) {
        const country = dataset.countries[day % dataset.countries.length];
        activate(root, dataset, day, country);
      }
    } catch {
      if (!root.isConnected) return;
      root.querySelector("#geography-content").innerHTML = '<p class="empty">The map could not load.</p>'
        + '<button type="button" class="button secondary">Try again</button>';
      root.querySelector("#geography-content button").addEventListener("click", () => render(true));
    }
  }

  return {render, leave};
}
