/* UI layer for Clean Air Quest: reads inputs, calls CleanAir (core.js), renders results. */
"use strict";
(function () {
  const C = window.CleanAir;
  const STORAGE_KEY = "clean-air-quest-v1";
  const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
  const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
  const FETCH_TIMEOUT_MS = 8000;
  const MAX_SAVED_TASKS = 20;
  const ICONS = { play: "🛝", exercise: "🏃", windows: "🪟", mask: "😷", commute: "🚌" };
  const ANSWER_OPTIONS = [["yes", "Yes"], ["sometimes", "Sometimes"], ["no", "No"]];

  const state = { aqi: null, household: [], answers: {}, done: [] };
  let tasks = [];

  const $ = (id) => document.getElementById(id);

  /** Create an element. Children are text or nodes, never HTML, so user data cannot inject markup. */
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value === null) continue;
      node.setAttribute(key, value === true ? "" : String(value));
    }
    node.append(...children);
    return node;
  }

  function bar(pct) {
    const fill = h("span", { class: "fill" });
    fill.style.setProperty("--w", String(pct));
    return h("span", { class: "bar", "aria-hidden": "true" }, fill);
  }

  // ---------- storage ----------
  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      state.aqi = C.isValidAqi(raw.aqi) ? raw.aqi : null;
      state.household = C.normaliseHousehold(raw.household);
      state.answers = C.sanitizeAnswers(raw.answers);
      state.done = Array.isArray(raw.done)
        ? raw.done.filter((id) => typeof id === "string" && id.length < 40).slice(0, MAX_SAVED_TASKS)
        : [];
    } catch (err) {
      // Storage unavailable or corrupted: start with a clean state.
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      // Private mode or full storage: the app still works for this session.
    }
  }

  // ---------- today ----------
  function renderToday() {
    const band = state.aqi === null ? null : C.getBand(state.aqi);
    const card = $("today-card");
    card.replaceChildren();
    card.dataset.band = band ? band.id : "none";

    const scale = h("div", { class: "scale", "aria-hidden": "true" }, h("span", { class: "marker" }));
    scale.style.setProperty("--pos", String(band ? state.aqi / 5 : 0));
    card.append(
      h("div", { class: "aqi-number" }, band ? String(state.aqi) : "–"),
      h("p", { class: "aqi-label" }, band ? band.label : "Enter the AQI"),
      scale,
      h("p", {}, band ? band.headline : "Add today's AQI to see what is safe for your family.")
    );
    if (band && C.isSensitive(state.household)) {
      card.append(h("p", { class: "note" }, "Rules are stricter because someone at home is more sensitive to smog."));
    }

    const grid = $("verdicts");
    grid.replaceChildren();
    if (!band) return;
    for (const v of C.getVerdicts(state.aqi, state.household)) {
      grid.append(h("article", { class: "verdict", "data-status": v.status },
        h("h3", {}, `${ICONS[v.id]} ${v.title}`),
        h("p", { class: "tag" }, v.label),
        h("p", {}, v.advice)));
    }
  }

  function setAqi(value) {
    state.aqi = value;
    saveState();
    renderToday();
  }

  // ---------- live data ----------
  const say = (message) => { $("live-status").textContent = message; };

  async function fetchJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadAqi(lat, lon, label) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { say("Could not read that location."); return; }
    say("Loading live air quality…");
    try {
      const data = await fetchJson(`${AIR_URL}?latitude=${lat}&longitude=${lon}&current=us_aqi`);
      const value = Number(data.current && data.current.us_aqi);
      if (!Number.isFinite(value)) throw new Error("No AQI in response");
      const aqi = Math.min(C.MAX_AQI, Math.max(0, Math.round(value)));
      $("aqi-input").value = String(aqi);
      setAqi(aqi);
      say(`Live US AQI for ${label} loaded. Edit it if your local monitor differs.`);
    } catch (err) {
      say("Could not load live data. Type the AQI instead.");
    }
  }

  async function searchCity() {
    const name = $("city-input").value.trim();
    if (!name) { say("Type a city name first."); return; }
    say("Searching…");
    try {
      const data = await fetchJson(`${GEO_URL}?count=1&name=${encodeURIComponent(name)}`);
      const place = data.results && data.results[0];
      if (!place) { say("City not found. Check the spelling or type the AQI."); return; }
      await loadAqi(place.latitude, place.longitude, place.name);
    } catch (err) {
      say("Could not reach the air quality service. Type the AQI instead.");
    }
  }

  function useLocation() {
    if (!navigator.geolocation) { say("Location is not available. Search your city instead."); return; }
    say("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => loadAqi(pos.coords.latitude, pos.coords.longitude, "your location"),
      () => say("Location was blocked. Search your city instead."),
      { timeout: FETCH_TIMEOUT_MS }
    );
  }

  // ---------- audit ----------
  function buildAuditForm() {
    const form = $("audit-form");
    for (const q of C.QUESTIONS) {
      const group = h("fieldset", { class: "q" }, h("legend", {}, q.text));
      for (const [value, label] of ANSWER_OPTIONS) {
        const id = `q-${q.id}-${value}`;
        const input = h("input", { type: "radio", name: q.id, value, id, checked: state.answers[q.id] === value });
        group.append(h("span", { class: "opt" }, input, h("label", { for: id }, label)));
      }
      form.append(group);
    }
    form.addEventListener("change", (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.type === "radio") {
        state.answers[target.name] = target.value;
        state.answers = C.sanitizeAnswers(state.answers);
        saveState();
        renderAudit();
        renderQuest();
      }
    });
  }

  function renderAudit() {
    const { score, answered, total } = C.scoreAudit(state.answers);
    $("score-ring").style.setProperty("--pct", String(score));
    $("score-value").textContent = String(score);
    $("score-grade").textContent = answered ? C.grade(score).label : "Answer the questions";
    $("score-answered").textContent = `${answered} of ${total} answered`;

    const areas = $("areas");
    areas.replaceChildren();
    for (const a of C.areaScores(state.answers)) {
      areas.append(h("li", {}, `${a.label}: ${a.percent}%`, bar(a.percent)));
    }

    const fixes = $("fixes");
    fixes.replaceChildren();
    const list = C.priorityFixes(state.answers, 3);
    if (!answered) fixes.append(h("li", {}, "Answer the questions to see your top fixes."));
    else if (!list.length) fixes.append(h("li", {}, "Nothing urgent. Keep up the good habits."));
    else list.forEach((fix) => fixes.append(h("li", {}, fix.text)));
  }

  // ---------- quest ----------
  function renderQuestProgress() {
    const p = C.challengeProgress(tasks, state.done);
    $("challenge-text").textContent = `${p.done} of ${p.total} done`;
    $("challenge-points").textContent = `${p.points} points`;
    $("challenge-fill").style.setProperty("--w", String(p.percent));
    $("challenge-bar").setAttribute("aria-valuenow", String(p.percent));
  }

  function renderQuest() {
    tasks = C.buildChallenge(state.answers);
    const list = $("challenge-list");
    list.replaceChildren();
    for (const t of tasks) {
      const id = `task-${t.id}`;
      const input = h("input", { type: "checkbox", id, "data-task": t.id, checked: state.done.includes(t.id) });
      list.append(h("li", {}, input,
        h("label", { for: id }, h("strong", {}, `Day ${t.day}. `), `${t.title} (+${t.points} pts)`)));
    }
    renderQuestProgress();
  }

  async function shareProgress() {
    const p = C.challengeProgress(tasks, state.done);
    const text = C.summaryText({ aqi: state.aqi, score: C.scoreAudit(state.answers).score, points: p.points });
    const status = $("share-status");
    try {
      if (navigator.share) await navigator.share({ text });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(text); status.textContent = "Summary copied. Paste it in your family chat."; }
      else status.textContent = "Sharing is not supported in this browser.";
    } catch (err) {
      // The person closed the share sheet or clipboard access was denied.
    }
  }

  function resetAll() {
    if (!window.confirm("Clear your answers, progress and AQI from this device?")) return;
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* nothing to clear */ }
    window.location.reload();
  }

  // ---------- start-up ----------
  function init() {
    loadState();
    if (state.aqi !== null) $("aqi-input").value = String(state.aqi);
    document.querySelectorAll('input[name="household"]').forEach((box) => {
      box.checked = state.household.includes(box.value);
      box.addEventListener("change", () => {
        state.household = C.normaliseHousehold([...document.querySelectorAll('input[name="household"]:checked')].map((b) => b.value));
        saveState();
        renderToday();
      });
    });
    $("aqi-input").addEventListener("input", (event) => {
      const raw = event.target.value;
      const n = Number(raw);
      if (raw !== "" && C.isValidAqi(n)) { say(""); setAqi(n); }
      else { say(raw === "" ? "" : "Enter a number from 0 to 500."); setAqi(null); }
    });
    $("btn-city").addEventListener("click", searchCity);
    $("btn-geo").addEventListener("click", useLocation);
    $("btn-share").addEventListener("click", shareProgress);
    $("btn-reset").addEventListener("click", resetAll);
    $("challenge-list").addEventListener("change", (event) => {
      const id = event.target.dataset.task;
      if (!id) return;
      state.done = event.target.checked ? [...new Set([...state.done, id])] : state.done.filter((x) => x !== id);
      saveState();
      renderQuestProgress();
    });
    buildAuditForm();
    renderToday();
    renderAudit();
    renderQuest();
  }

  init();
})();