/* UI layer for Clean Air Quest: reads inputs, calls CleanAir (core.js), renders results. */
"use strict";
(function () {
  const C = window.CleanAir;
  const STORAGE_KEY = "clean-air-quest-v1";
  const FETCH_TIMEOUT_MS = 8000;
  const SCALE_PERCENT_PER_AQI = 100 / C.MAX_AQI;
  const TOP_FIX_COUNT = 3;
  const HOUSEHOLD_SELECTOR = 'input[name="household"]';
  const ICONS = Object.freeze({ play: "🛝", exercise: "🏃", windows: "🪟", mask: "😷", commute: "🚌" });
  const ANSWER_OPTIONS = Object.freeze([["yes", "Yes"], ["sometimes", "Sometimes"], ["no", "No"]]);

  /** @typedef {{aqi: (number|null), household: string[], answers: Object<string, string>, done: string[]}} AppState */
  /** @type {AppState} */
  const state = C.sanitizeState({});
  /** @type {{id: string, title: string, points: number, day: number}[]} */
  let tasks = [];

  /** @param {string} id @returns {HTMLElement} the element with that id */
  const $ = (id) => document.getElementById(id);

  // ---------- small DOM helpers ----------

  /**
   * Create an element. Children are text or nodes, never HTML, so user data cannot inject markup.
   * @param {string} tag
   * @param {Object<string, (string|boolean|null)>} [attrs]
   * @param {...(string|Node)} children
   * @returns {HTMLElement}
   */
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value === null) continue;
      node.setAttribute(key, value === true ? "" : String(value));
    }
    node.append(...children);
    return node;
  }

  /** @param {number} pct 0..100 @returns {HTMLElement} a decorative progress bar */
  function bar(pct) {
    const fill = h("span", { class: "fill" });
    fill.style.setProperty("--w", String(pct));
    return h("span", { class: "bar", "aria-hidden": "true" }, fill);
  }

  /** @param {string} message text for the live status line */
  function say(message) {
    $("live-status").textContent = message;
  }

  // ---------- storage ----------

  /** Restore saved state, ignoring anything missing or corrupted. */
  function loadState() {
    try {
      Object.assign(state, C.sanitizeState(JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")));
    } catch {
      // Storage unavailable or corrupted JSON: keep the empty state.
    }
  }

  /** Save state on this device only. */
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Private mode or full storage: the app still works for this session.
    }
  }

  // ---------- today ----------

  /** Draw the AQI number, band label, scale marker and headline. */
  function renderAqiCard() {
    const band = state.aqi === null ? null : C.getBand(state.aqi);
    const card = $("today-card");
    card.replaceChildren();
    card.dataset.band = band ? band.id : "none";

    const scale = h("div", { class: "scale", "aria-hidden": "true" }, h("span", { class: "marker" }));
    scale.style.setProperty("--pos", String(band ? state.aqi * SCALE_PERCENT_PER_AQI : 0));
    card.append(
      h("div", { class: "aqi-number" }, band ? String(state.aqi) : "–"),
      h("p", { class: "aqi-label" }, band ? band.label : "Enter the AQI"),
      scale,
      h("p", {}, band ? band.headline : "Add today's AQI to see what is safe for your family.")
    );
    if (band && C.isSensitive(state.household)) {
      card.append(h("p", { class: "note" }, "Rules are stricter because someone at home is more sensitive to smog."));
    }
  }

  /** Draw the go / take care / avoid cards for the current AQI. */
  function renderVerdicts() {
    const grid = $("verdicts");
    grid.replaceChildren();
    if (state.aqi === null) return;
    for (const v of C.getVerdicts(state.aqi, state.household)) {
      grid.append(h("article", { class: "verdict", "data-status": v.status },
        h("h3", {}, `${ICONS[v.id]} ${v.title}`),
        h("p", { class: "tag" }, v.label),
        h("p", {}, v.advice)));
    }
  }

  /** Redraw everything that depends on the AQI or household. */
  function renderToday() {
    renderAqiCard();
    renderVerdicts();
  }

  /** @param {number|null} value the new AQI, or null to clear it */
  function setAqi(value) {
    state.aqi = value;
    saveState();
    renderToday();
  }

  // ---------- live data ----------

  /** @param {string} url @returns {Promise<any>} parsed JSON, failing after a timeout */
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

  /**
   * Load the live AQI for a place and show it.
   * @param {number} lat
   * @param {number} lon
   * @param {string} label place name for the status message
   */
  async function loadAqi(lat, lon, label) {
    const url = C.buildAirUrl(lat, lon);
    if (!url) { say("Could not read that location."); return; }
    say("Loading live air quality…");
    try {
      const aqi = C.parseAirResponse(await fetchJson(url));
      if (aqi === null) throw new Error("No AQI in response");
      $("aqi-input").value = String(aqi);
      setAqi(aqi);
      say(`Live US AQI for ${label} loaded. Edit it if your local monitor differs.`);
    } catch {
      say("Could not load live data. Type the AQI instead.");
    }
  }

  /** Look up the typed city, then load its AQI. */
  async function searchCity() {
    const url = C.buildGeoUrl($("city-input").value);
    if (!url) { say("Type a city name first."); return; }
    say("Searching…");
    try {
      const data = await fetchJson(url);
      const place = data.results && data.results[0];
      if (!place) { say("City not found. Check the spelling or type the AQI."); return; }
      await loadAqi(place.latitude, place.longitude, place.name);
    } catch {
      say("Could not reach the air quality service. Type the AQI instead.");
    }
  }

  /** Use the browser's location to load the AQI. */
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

  /** @param {{id: string, text: string}} q @returns {HTMLElement} one radio-group question */
  function buildQuestion(q) {
    const group = h("fieldset", { class: "q" }, h("legend", {}, q.text));
    for (const [value, label] of ANSWER_OPTIONS) {
      const id = `q-${q.id}-${value}`;
      const input = h("input", { type: "radio", name: q.id, value, id, checked: state.answers[q.id] === value });
      group.append(h("span", { class: "opt" }, input, h("label", { for: id }, label)));
    }
    return group;
  }

  /** @param {Event} event change event from the audit form */
  function onAuditChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "radio") return;
    state.answers[target.name] = target.value;
    state.answers = C.sanitizeAnswers(state.answers);
    saveState();
    renderAudit();
    renderQuest();
  }

  /** Build the audit questions once and listen for answers. */
  function buildAuditForm() {
    const form = $("audit-form");
    C.QUESTIONS.forEach((q) => form.append(buildQuestion(q)));
    form.addEventListener("change", onAuditChange);
  }

  /** Draw the per-area score bars. */
  function renderAreas() {
    const list = $("areas");
    list.replaceChildren();
    for (const a of C.areaScores(state.answers)) {
      list.append(h("li", {}, `${a.label}: ${a.percent}%`, bar(a.percent)));
    }
  }

  /** @param {number} answered how many questions have an answer */
  function renderFixes(answered) {
    const list = $("fixes");
    list.replaceChildren();
    const fixes = C.priorityFixes(state.answers, TOP_FIX_COUNT);
    if (!answered) list.append(h("li", {}, "Answer the questions to see your top fixes."));
    else if (!fixes.length) list.append(h("li", {}, "Nothing urgent. Keep up the good habits."));
    else fixes.forEach((fix) => list.append(h("li", {}, fix.text)));
  }

  /** Redraw the score ring, area bars and top fixes. */
  function renderAudit() {
    const { score, answered, total } = C.scoreAudit(state.answers);
    $("score-ring").style.setProperty("--pct", String(score));
    $("score-value").textContent = String(score);
    $("score-grade").textContent = answered ? C.grade(score).label : "Answer the questions";
    $("score-answered").textContent = `${answered} of ${total} answered`;
    renderAreas();
    renderFixes(answered);
  }

  // ---------- quest ----------

  /** Update the quest progress text, points and bar. */
  function renderQuestProgress() {
    const p = C.challengeProgress(tasks, state.done);
    $("challenge-text").textContent = `${p.done} of ${p.total} done`;
    $("challenge-points").textContent = `${p.points} points`;
    $("challenge-fill").style.setProperty("--w", String(p.percent));
    $("challenge-bar").setAttribute("aria-valuenow", String(p.percent));
  }

  /** @param {{id: string, title: string, points: number, day: number}} t @returns {HTMLElement} */
  function buildTaskItem(t) {
    const id = `task-${t.id}`;
    const input = h("input", { type: "checkbox", id, "data-task": t.id, checked: state.done.includes(t.id) });
    return h("li", {}, input,
      h("label", { for: id }, h("strong", {}, `Day ${t.day}. `), `${t.title} (+${t.points} pts)`));
  }

  /** Rebuild the seven tasks from the current audit answers. */
  function renderQuest() {
    tasks = C.buildChallenge(state.answers);
    const list = $("challenge-list");
    list.replaceChildren();
    tasks.forEach((t) => list.append(buildTaskItem(t)));
    renderQuestProgress();
  }

  /** Share or copy a short progress summary. */
  async function shareProgress() {
    const p = C.challengeProgress(tasks, state.done);
    const text = C.summaryText({ aqi: state.aqi, score: C.scoreAudit(state.answers).score, points: p.points });
    try {
      if (navigator.share) {
        await navigator.share({ text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        $("share-status").textContent = "Summary copied. Paste it in your family chat.";
      } else {
        $("share-status").textContent = "Sharing is not supported in this browser.";
      }
    } catch {
      // The person closed the share sheet or clipboard access was denied.
    }
  }

  /** Clear saved data after confirmation, then reload. */
  function resetAll() {
    if (!window.confirm("Clear your answers, progress and AQI from this device?")) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
    window.location.reload();
  }

  // ---------- start-up ----------

  /** Wire the household checkboxes to the state. */
  function bindHousehold() {
    document.querySelectorAll(HOUSEHOLD_SELECTOR).forEach((box) => {
      box.checked = state.household.includes(box.value);
      box.addEventListener("change", () => {
        const checked = [...document.querySelectorAll(`${HOUSEHOLD_SELECTOR}:checked`)].map((b) => b.value);
        state.household = C.normaliseHousehold(checked);
        saveState();
        renderToday();
      });
    });
  }

  /** Wire the AQI number field. */
  function bindAqiInput() {
    const input = $("aqi-input");
    if (state.aqi !== null) input.value = String(state.aqi);
    input.addEventListener("input", () => {
      const { status, value } = C.parseAqiInput(input.value);
      input.setAttribute("aria-invalid", String(status === "invalid"));
      say(status === "invalid" ? "Enter a number from 0 to 500." : "");
      setAqi(value);
    });
  }

  /** Wire the quest checklist and the buttons. */
  function bindQuestAndButtons() {
    $("challenge-list").addEventListener("change", (event) => {
      const id = event.target.dataset.task;
      if (!id) return;
      state.done = C.toggleId(state.done, id, event.target.checked);
      saveState();
      renderQuestProgress();
    });
    $("btn-city").addEventListener("click", searchCity);
    $("btn-geo").addEventListener("click", useLocation);
    $("btn-share").addEventListener("click", shareProgress);
    $("btn-reset").addEventListener("click", resetAll);
  }

  /** Start the app. */
  function init() {
    loadState();
    bindHousehold();
    bindAqiInput();
    bindQuestAndButtons();
    buildAuditForm();
    renderToday();
    renderAudit();
    renderQuest();
  }

  init();
})();