"use strict";

function createGeography({content, escapeHTML, normalized}) {
  const key = "sevennews.geography.v1";
  const views = {
    World: [-180, -57, 180, 84],
    Europe: [-27, 33, 45, 73],
    Africa: [-25, -38, 56, 39],
    Asia: [25, -11, 152, 62],
    "Eastern Mediterranean": [23, 25, 43, 38],
    "North America": [-170, 5, -47, 79],
    "South America": [-85, -57, -31, 15],
    Oceania: [108, -53, 180, 7],
  };
  const namesWithThe = new Set(["ARE", "COD", "COG", "DOM", "GAZ", "GBR", "MDV", "MHL", "NLD", "PHL", "PSE", "SLB", "USA"]);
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
    if (/^[1-9]\d{0,2}(?:[,.]\d{3})+$/.test(compact)) {
      return Number(compact.replace(/[,.]/g, ""));
    }
    const match = /^(\d+(?:[.,]\d+)?|[.,]\d+)(m|million)?$/.exec(compact);
    if (!match) return NaN;
    const amount = Number(match[1].replace(",", "."));
    return match[2] || /[,.]/.test(match[1]) ? Math.round(amount * 1_000_000) : amount;
  }

  function cityKey(city) {
    return normalized(city).replace(/[^a-z0-9]/g, "");
  }

  function getResult(day) {
    try {
      const result = JSON.parse(localStorage.getItem(key));
      return result?.day === day ? result : null;
    } catch {
      return null;
    }
  }

  function mapPaths(features) {
    return features.map(([code, name, polygons]) => {
      const path = new Path2D();
      let area = -1;
      let marker;
      for (const polygon of polygons) {
        for (const ring of polygon) {
          path.moveTo(ring[0][0], -ring[0][1]);
          let [west, south] = ring[0];
          let east = west;
          let north = south;
          for (const [longitude, latitude] of ring.slice(1)) path.lineTo(longitude, -latitude);
          path.closePath();
          if (ring !== polygon[0]) continue;
          for (const [longitude, latitude] of ring) {
            west = Math.min(west, longitude);
            east = Math.max(east, longitude);
            south = Math.min(south, latitude);
            north = Math.max(north, latitude);
          }
          const ringArea = (east - west) * (north - south);
          if (ringArea > area) {
            area = ringArea;
            marker = {lon: (east + west) / 2, lat: (north + south) / 2, span: Math.max(east - west, north - south)};
          }
        }
      }
      return {code, name, path, marker};
    });
  }

  function activate(root, data, day, country, savedResult) {
    const place = (namesWithThe.has(country.code) ? "the " : "") + country.name;
    root.querySelector("#geography-content").innerHTML = `<div class="geo-question">
      <h2>Where is ${escapeHTML(place)}?</h2>
      <div class="geo-tools">
        <label for="geo-view">Map view</label><select id="geo-view">
          ${Object.keys(views).map(name => `<option>${name}</option>`).join("")}
        </select>
        <div class="geo-zoom">
          <button type="button" id="geo-zoom-in" class="button secondary" aria-pressed="false" aria-label="Zoom in">+</button>
          <button type="button" id="geo-zoom-out" class="button secondary" aria-label="Zoom out" disabled>−</button>
        </div>
      </div>
      <canvas id="geo-map" aria-label="Unlabelled map with country boundaries"></canvas>
      <div class="geo-map-actions">
        <p id="geo-map-status" class="field-hint" aria-live="polite">Tap a country to mark your guess.</p>
        <button type="button" id="geo-skip" class="text-button">Skip map</button>
      </div>
      <form id="geo-quiz" hidden>
        <div class="geo-fields">
          <div><label for="geo-capital">${escapeHTML(country.cityLabel)}</label>
            <input id="geo-capital" name="capital" maxlength="100" autocomplete="off" spellcheck="false" required></div>
          <div><label for="geo-population">Population estimate</label>
            <input id="geo-population" name="population" inputmode="decimal" maxlength="24" autocomplete="off"
              placeholder="e.g. 7.5m or 7,500,000" aria-describedby="geo-population-hint" required>
            <p class="field-hint" id="geo-population-hint">Use a whole count or add m for millions. Within 10% counts as correct.</p></div>
        </div>
        <p class="form-status" id="geo-error" role="status" hidden></p>
        <button class="button primary" type="submit">Check answers</button>
      </form>
      <section id="geo-result" class="geo-result" aria-label="Geography results" hidden></section>
      <p class="reader-note geo-credit">Map by <a href="https://www.naturalearthdata.com/downloads/50m-cultural-vectors/"
        target="_blank" rel="noopener noreferrer">Natural Earth</a>. Small places are marked with dots.</p>
    </div>`;
    const map = root.querySelector("#geo-map");
    const context = map.getContext("2d");
    const view = root.querySelector("#geo-view");
    const zoomIn = root.querySelector("#geo-zoom-in");
    const zoomOut = root.querySelector("#geo-zoom-out");
    const status = root.querySelector("#geo-map-status");
    const skip = root.querySelector("#geo-skip");
    const form = root.querySelector("#geo-quiz");
    const error = root.querySelector("#geo-error");
    const results = root.querySelector("#geo-result");
    const features = mapPaths(data.map);
    const quizCodes = new Set(data.countries.map(place => place.code));
    const isAnswer = code => code === country.code || (country.code === "PSE" && code === "GAZ");
    const zoom = [];
    let zooming = false;
    let dots = [];
    let result = savedResult;
    let selected = result?.selected || "";
    let skipped = false;
    let transform;

    function draw() {
      const {width, height} = map.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      map.width = Math.round(width * ratio);
      map.height = Math.round(height * ratio);
      const [west, south, east, north] = zoom.at(-1) || views[view.value];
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
      const fill = code => result && isAnswer(code) ? color("answer")
        : code === selected ? color("guess") : color("land");
      for (const feature of features) {
        context.fillStyle = fill(feature.code);
        context.fill(feature.path, "evenodd");
        context.stroke(feature.path);
      }
      context.resetTransform();
      dots = [];
      for (const {code, name, marker} of features) {
        if (!quizCodes.has(code) || !marker || marker.span * scale >= 6 * ratio) continue;
        const point = {code, name, x: marker.lon * scale + x, y: -marker.lat * scale + y};
        dots.push(point);
        context.beginPath();
        context.arc(point.x, point.y, 3 * ratio, 0, Math.PI * 2);
        context.fillStyle = code === selected || result && isAnswer(code) ? fill(code) : color("border");
        context.fill();
      }
    }

    function updateMapStatus() {
      zoomIn.setAttribute("aria-pressed", String(zooming));
      zoomIn.disabled = zoom.length >= 6;
      zoomOut.disabled = !zoom.length;
      status.textContent = zooming ? "Tap an area to zoom in."
        : result ? "The answer is highlighted in green."
        : selected ? "Location selected. Enter the other answers below."
        : skipped ? "Map skipped. You can still tap a place."
        : "Tap the map to mark your guess.";
    }

    function showResult(focus) {
      const matched = isAnswer(result.selected);
      const capitalCorrect = [country.capital, ...country.aliases].some(city => cityKey(city) === cityKey(result.capital));
      const close = Math.abs(result.population - country.population) <= country.population * .1;
      const mapGuess = features.find(feature => feature.code === result.selected)?.name;
      const mapFeedback = matched ? "Country located correctly." : mapGuess ? "You picked " + mapGuess + "." : "Map question skipped.";
      results.innerHTML = `<h3 tabindex="-1">Your results</h3><ul>
        <li><strong>Map.</strong> ${escapeHTML(mapFeedback)} ${escapeHTML(country.name)} is highlighted.</li>
        <li><strong>${country.code === "GAZ" ? "City" : "Capital / seat"}.</strong> ${escapeHTML(country.capital)}.
          ${capitalCorrect ? "Correct." : "You entered " + escapeHTML(result.capital) + "."}
          ${escapeHTML(country.cityNote)}</li>
        <li><strong>Population.</strong> ${number.format(country.population)} people (${country.year}).
          Your estimate of ${number.format(result.population)} was ${close ? "within 10%" : "more than 10% off"}.</li></ul>`;
      const source = document.createElement("a");
      source.href = country.sourceUrl;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = country.source;
      const credit = document.createElement("p");
      credit.className = "reader-note geo-credit";
      credit.append("Population source: ", source);
      if (country.source === "World Bank") {
        const license = document.createElement("a");
        license.href = "https://creativecommons.org/licenses/by/4.0/";
        license.textContent = "CC BY 4.0";
        credit.append(" (", license, ")");
      }
      results.append(credit);
      form.hidden = true;
      results.hidden = false;
      skip.hidden = true;
      if (!matched || !focus) {
        zoom.length = 0;
        const region = country.code === "GAZ" || country.code === "PSE" ? "Eastern Mediterranean" : country.region;
        view.value = Object.hasOwn(views, region) ? region : "World";
      }
      zooming = false;
      updateMapStatus();
      draw();
      if (focus) results.querySelector("h3").focus();
    }

    map.addEventListener("click", event => {
      if ((result && !zooming) || !transform) return;
      const box = map.getBoundingClientRect();
      const {scale, x, y} = transform;
      const pixelX = (event.clientX - box.left) * map.width / box.width;
      const pixelY = (event.clientY - box.top) * map.height / box.height;
      const longitude = (pixelX - x) / scale;
      const latitude = (y - pixelY) / scale;
      if (zooming) {
        const [west, south, east, north] = zoom.at(-1) || views[view.value];
        const dx = (east - west) / 4;
        const dy = (north - south) / 4;
        zoom.push([longitude - dx, latitude - dy, longitude + dx, latitude + dy]);
        zooming = false;
        updateMapStatus();
        draw();
        return;
      }
      const marker = dots.map(dot => ({dot, distance: Math.hypot(dot.x - pixelX, dot.y - pixelY)}))
        .sort((a, b) => a.distance - b.distance)[0];
      const place = marker?.distance <= 7 * map.width / box.width ? marker.dot
        : features.findLast(feature => context.isPointInPath(feature.path, longitude, -latitude, "evenodd"));
      if (!place) {
        if (!selected && !skipped) status.textContent = "Choose a land area to mark your guess.";
        return;
      }
      selected = place.code;
      skipped = false;
      error.hidden = true;
      form.hidden = false;
      updateMapStatus();
      draw();
    });
    view.addEventListener("change", () => {
      zoom.length = 0;
      zooming = false;
      updateMapStatus();
      draw();
    });
    zoomIn.addEventListener("click", () => {
      zooming = !zooming;
      updateMapStatus();
    });
    zoomOut.addEventListener("click", () => {
      zoom.pop();
      zooming = false;
      updateMapStatus();
      draw();
    });
    skip.addEventListener("click", () => {
      selected = "";
      skipped = true;
      error.hidden = true;
      form.hidden = false;
      updateMapStatus();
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
        const saved = getResult(day);
        const previous = saved && dataset.countries.find(country => country.code === saved.code);
        const country = previous || dataset.countries[day % dataset.countries.length];
        activate(root, dataset, day, country, previous ? saved : null);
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
