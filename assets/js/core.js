/**
 * Clean Air Quest: pure logic (no DOM access), so everything here is unit-tested in Node.
 * In the browser it is exposed as window.CleanAir.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CleanAir = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_AQI = 500;
  const SENSITIVE_SHIFT = 75; // stricter thresholds when vulnerable people live at home
  const BASE_POINTS = 10;
  const FIX_DAYS = 5;
  const MAX_ID_LENGTH = 40;
  const MAX_SAVED_TASKS = 20;
  const AIR_API = "https://air-quality-api.open-meteo.com/v1/air-quality";
  const GEO_API = "https://geocoding-api.open-meteo.com/v1/search";
  const HOUSEHOLD_KEYS = Object.freeze(["children", "elderly", "respiratory", "pregnant"]);
  const ANSWER_FACTOR = Object.freeze({ yes: 1, sometimes: 0.5, no: 0 });

  /** India CPCB AQI categories. `id` drives CSS colours, so no colours live in JS. */
  const BANDS = Object.freeze([
    { max: 50, id: "good", label: "Good", headline: "Fresh-air day. Enjoy it outside." },
    { max: 100, id: "satisfactory", label: "Satisfactory", headline: "Fine for most people today." },
    { max: 200, id: "moderate", label: "Moderate", headline: "Sensitive family members should take care." },
    { max: 300, id: "poor", label: "Poor", headline: "Smog day. Switch to the family clean-air routine." },
    { max: 400, id: "verypoor", label: "Very poor", headline: "Heavy smog. Stay in and protect the bedroom air." },
    { max: 500, id: "severe", label: "Severe", headline: "Health emergency level. Avoid going out." },
  ]);

  const AREAS = Object.freeze([
    { id: "kitchen", label: "Kitchen" },
    { id: "home", label: "Home air" },
    { id: "health", label: "Health habits" },
    { id: "travel", label: "Travel" },
    { id: "community", label: "Community" },
  ]);

  /** Home audit questions. `weight` is the impact on indoor and outdoor smog exposure. */
  const QUESTIONS = Object.freeze([
    { id: "cook-vent", area: "kitchen", weight: 8, text: "Do you run the chimney or exhaust fan while cooking?", fix: "Switch on the chimney or exhaust fan every time you cook, and for 10 minutes after." },
    { id: "clean-fuel", area: "kitchen", weight: 10, text: "Do you cook on LPG, PNG or induction rather than wood, coal or cow-dung?", fix: "Plan a switch to LPG, PNG or induction. Until then, cook outdoors or by an open window." },
    { id: "no-burn", area: "community", weight: 10, text: "Is your home free of burning for warmth or waste (wood, coal, leaves, plastic)?", fix: "Replace burning with layers, blankets or a thermostat heater, and send waste to the collection point." },
    { id: "seal", area: "home", weight: 6, text: "Are door and window gaps sealed or draught-stripped?", fix: "Seal the bedroom gaps first with draught strips or rolled damp towels." },
    { id: "air-timing", area: "home", weight: 7, text: "On smog days, do you open windows only when the outdoor air is cleaner?", fix: "Air the home for 5 to 10 minutes in the afternoon, then close up again." },
    { id: "wet-clean", area: "home", weight: 5, text: "Do you wet-mop or wipe surfaces instead of dry sweeping?", fix: "Swap dry sweeping for wet mopping and damp cloths this week." },
    { id: "purifier", area: "home", weight: 8, text: "Does the main bedroom have an air purifier or a DIY box-fan filter?", fix: "Run a purifier in the bedroom, or build a Corsi-Rosenthal box from a box fan and four MERV-13 filters." },
    { id: "filter-care", area: "home", weight: 5, text: "Are AC, exhaust and purifier filters cleaned or replaced on schedule?", fix: "Clean or replace the AC, exhaust and purifier filters before peak smog weeks." },
    { id: "mask-stock", area: "health", weight: 6, text: "Does everyone in the family have a well-fitted N95 or FFP2 mask?", fix: "Get a fitted N95 for each family member and keep one in every bag." },
    { id: "check-aqi", area: "health", weight: 4, text: "Do you check the AQI each morning before planning the day?", fix: "Check the AQI every morning and plan outings around it." },
    { id: "idling", area: "travel", weight: 6, text: "Do you switch off the engine when waiting? (No vehicle? Answer yes.)", fix: "Switch off the engine whenever you wait for more than a minute." },
    { id: "shared-trips", area: "travel", weight: 7, text: "Do you carpool, use public transport or combine errands?", fix: "Combine errands into one trip, or carpool or take the metro or bus once this week." },
  ]);

  const TOTAL_WEIGHT = QUESTIONS.reduce((sum, q) => sum + q.weight, 0);

  const BONUS_TASKS = Object.freeze([
    { id: "bonus-seal-check", title: "Check every family mask for a snug seal around nose and cheeks", points: 10 },
    { id: "bonus-bands", title: "Teach the family the AQI colour bands", points: 10 },
    { id: "bonus-wipe", title: "Wipe window sills and shelves with a damp cloth", points: 10 },
    { id: "bonus-note", title: "Put today's AQI on a note by the front door", points: 10 },
    { id: "bonus-neighbour", title: "Ask a neighbour to join a no-burning pledge", points: 10 },
  ]);
  const PLEDGE_TASK = Object.freeze({ id: "pledge", title: "Agree a family pledge: no burning, no idling, AQI check every day", points: 15 });
  const RETAKE_TASK = Object.freeze({ id: "retake", title: "Retake the home audit and compare your score", points: 15 });

  const SEVERITY = Object.freeze({ ok: 0, care: 1, stop: 2 });

  /** @param {unknown} n @returns {boolean} true for a finite number from 0 to 500 */
  function isValidAqi(n) {
    return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_AQI;
  }

  /** @param {number} aqi @returns {object|null} the CPCB band, or null for invalid input */
  function getBand(aqi) {
    return isValidAqi(aqi) ? BANDS.find((b) => aqi <= b.max) : null;
  }

  /** @param {unknown} list @returns {string[]} only known household keys, no duplicates */
  function normaliseHousehold(list) {
    return Array.isArray(list) ? HOUSEHOLD_KEYS.filter((k) => list.includes(k)) : [];
  }

  /** @param {unknown} list @returns {boolean} */
  function isSensitive(list) {
    return normaliseHousehold(list).length > 0;
  }

  /** AQI adjusted upward when children, elderly, respiratory or pregnant members are at home. */
  function effectiveAqi(aqi, household) {
    return aqi + (isSensitive(household) ? SENSITIVE_SHIFT : 0);
  }

  /**
   * Go / take care / avoid verdicts for the family's day.
   * @param {number} aqi
   * @param {string[]} household
   * @returns {{id:string,title:string,status:string,label:string,advice:string}[]}
   */
  function getVerdicts(aqi, household) {
    if (!isValidAqi(aqi)) throw new RangeError("AQI must be a number from 0 to 500");
    const eff = effectiveAqi(aqi, household);
    const pick = (limits, outcomes) => (eff <= limits[0] ? outcomes[0] : eff <= limits[1] ? outcomes[1] : outcomes[2]);
    return [
      { id: "play", title: "Outdoor play", ...pick([100, 200], [
        { status: "ok", label: "Good to go", advice: "Normal outdoor play is fine. Pick parks over main roads." },
        { status: "care", label: "Keep it short", advice: "Keep play under an hour, away from traffic, and skip dawn and dusk." },
        { status: "stop", label: "Play indoors", advice: "Move games indoors. Go out only for essentials." },
      ]) },
      { id: "exercise", title: "Exercise", ...pick([100, 150], [
        { status: "ok", label: "Good to go", advice: "Exercise outside as usual, ideally away from busy roads." },
        { status: "care", label: "Go light", advice: "Choose a gentle walk at the cleanest hour, or train indoors." },
        { status: "stop", label: "Train indoors", advice: "Skip outdoor workouts and school sports today." },
      ]) },
      { id: "windows", title: "Open windows", ...pick([100, 200], [
        { status: "ok", label: "Open up", advice: "Open windows for fresh air, especially in the afternoon." },
        { status: "care", label: "Air briefly", advice: "Open for 5 to 10 minutes at the cleanest hour, then close." },
        { status: "stop", label: "Keep shut", advice: "Keep windows closed and seal gaps. Run a purifier if you have one." },
      ]) },
      { id: "mask", title: "Mask", ...pick([100, 150], [
        { status: "ok", label: "Not needed", advice: "No mask needed today. Keep one in your bag for later." },
        { status: "care", label: "Carry an N95", advice: "Keep a fitted N95 handy for busy roads and crowded places." },
        { status: "stop", label: "Wear an N95", advice: "Wear a snug N95 or FFP2 outdoors. Cloth and surgical masks filter little PM2.5." },
      ]) },
      { id: "commute", title: "Getting around", ...pick([100, 200], [
        { status: "ok", label: "Any way", advice: "Walking, cycling and public transport are all great today." },
        { status: "care", label: "Share the ride", advice: "Prefer metro, bus or carpool, and avoid idling the engine." },
        { status: "stop", label: "Fewer trips", advice: "Combine errands, avoid peak hours and keep car windows shut." },
      ]) },
    ];
  }

  /** @param {unknown} obj @returns {Object<string,string>} only known question ids with valid answers */
  function sanitizeAnswers(obj) {
    const clean = {};
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return clean;
    for (const q of QUESTIONS) {
      const value = Object.prototype.hasOwnProperty.call(obj, q.id) ? obj[q.id] : undefined;
      if (typeof value === "string" && Object.prototype.hasOwnProperty.call(ANSWER_FACTOR, value)) clean[q.id] = value;
    }
    return clean;
  }

  /** Home Air Score from 0 to 100. Unanswered questions earn nothing. */
  function scoreAudit(answers) {
    const clean = sanitizeAnswers(answers);
    let earned = 0;
    let answered = 0;
    for (const q of QUESTIONS) {
      const a = clean[q.id];
      if (a) { answered += 1; earned += q.weight * ANSWER_FACTOR[a]; }
    }
    return { score: Math.round((earned / TOTAL_WEIGHT) * 100), answered, total: QUESTIONS.length };
  }

  /** Percentage score for each area of the home. */
  function areaScores(answers) {
    const clean = sanitizeAnswers(answers);
    return AREAS.map((area) => {
      const qs = QUESTIONS.filter((q) => q.area === area.id);
      const weight = qs.reduce((s, q) => s + q.weight, 0);
      const earned = qs.reduce((s, q) => s + (clean[q.id] ? q.weight * ANSWER_FACTOR[clean[q.id]] : 0), 0);
      return { area: area.id, label: area.label, percent: Math.round((earned / weight) * 100), answered: qs.filter((q) => clean[q.id]).length, total: qs.length };
    });
  }

  /** The biggest gaps among answered questions, highest impact first. */
  function priorityFixes(answers, limit = 3) {
    const clean = sanitizeAnswers(answers);
    return QUESTIONS.filter((q) => clean[q.id] && ANSWER_FACTOR[clean[q.id]] < 1)
      .map((q, order) => ({ id: q.id, area: q.area, text: q.fix, weight: q.weight, gap: q.weight * (1 - ANSWER_FACTOR[clean[q.id]]), order }))
      .sort((a, b) => b.gap - a.gap || a.order - b.order)
      .slice(0, Math.max(0, limit));
  }

  /** @param {number} score @returns {{id:string,label:string}} */
  function grade(score) {
    if (score >= 80) return { id: "ready", label: "Smog-ready" };
    if (score >= 60) return { id: "getting-there", label: "Getting there" };
    if (score >= 40) return { id: "needs-work", label: "Needs work" };
    return { id: "at-risk", label: "At risk" };
  }

  /** Seven daily tasks: five personalised fixes (or bonus habits), a family pledge, and a retake. */
  function buildChallenge(answers) {
    const tasks = priorityFixes(answers, FIX_DAYS).map((f) => ({ id: f.id, title: f.text, points: BASE_POINTS + f.weight }));
    for (const bonus of BONUS_TASKS) {
      if (tasks.length >= FIX_DAYS) break;
      tasks.push({ ...bonus });
    }
    tasks.push({ ...PLEDGE_TASK }, { ...RETAKE_TASK });
    return tasks.map((t, i) => ({ ...t, day: i + 1 }));
  }

  /** @param {{id:string,points:number}[]} tasks @param {string[]} doneIds */
  function challengeProgress(tasks, doneIds) {
    const done = new Set(Array.isArray(doneIds) ? doneIds : []);
    const finished = tasks.filter((t) => done.has(t.id));
    return {
      done: finished.length,
      total: tasks.length,
      points: finished.reduce((s, t) => s + t.points, 0),
      percent: tasks.length ? Math.round((finished.length / tasks.length) * 100) : 0,
    };
  }

  /** Short text a family can paste into a group chat. */
  function summaryText({ aqi, score, points }) {
    const band = getBand(aqi);
    const parts = ["Clean Air Quest:"];
    if (band) parts.push(`today's AQI is ${aqi} (${band.label}).`);
    parts.push(`Our Home Air Score is ${score}/100 (${grade(score).label}).`);
    if (points > 0) parts.push(`${points} quest points so far.`);
    return parts.join(" ");
  }

  /** @param {unknown} list @returns {string[]} short string ids only, capped to a safe length */
  function sanitizeDoneIds(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((id) => typeof id === "string" && id.length < MAX_ID_LENGTH).slice(0, MAX_SAVED_TASKS);
  }

  /** Validate anything read from storage and return a complete, safe app state. */
  function sanitizeState(raw) {
    const src = raw !== null && typeof raw === "object" ? raw : {};
    return {
      aqi: isValidAqi(src.aqi) ? src.aqi : null,
      household: normaliseHousehold(src.household),
      answers: sanitizeAnswers(src.answers),
      done: sanitizeDoneIds(src.done),
    };
  }

  /** Interpret the raw text of the AQI field. @returns {{status:"empty"|"valid"|"invalid",value:number|null}} */
  function parseAqiInput(raw) {
    const text = String(raw ?? "").trim();
    if (text === "") return { status: "empty", value: null };
    const n = Number(text);
    return isValidAqi(n) ? { status: "valid", value: n } : { status: "invalid", value: null };
  }

  /** Whole-number AQI (clamped to 0..500) from an Open-Meteo air quality response, or null. */
  function parseAirResponse(data) {
    const value = data && data.current ? data.current.us_aqi : undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    return Math.min(MAX_AQI, Math.max(0, Math.round(value)));
  }

  /** @returns {string|null} live AQI request URL, or null for non-finite coordinates */
  function buildAirUrl(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) ? `${AIR_API}?latitude=${lat}&longitude=${lon}&current=us_aqi` : null;
  }

  /** @returns {string|null} city search URL, or null for an empty name */
  function buildGeoUrl(name) {
    const query = String(name ?? "").trim();
    return query ? `${GEO_API}?count=1&name=${encodeURIComponent(query)}` : null;
  }

  /** Add or remove an id from a list without mutating it. */
  function toggleId(list, id, on) {
    const rest = list.filter((x) => x !== id);
    return on ? [...rest, id] : rest;
  }

  return {
    MAX_AQI, BANDS, AREAS, QUESTIONS, HOUSEHOLD_KEYS, SEVERITY,
    isValidAqi, getBand, normaliseHousehold, isSensitive, effectiveAqi, getVerdicts,
    sanitizeAnswers, scoreAudit, areaScores, priorityFixes, grade, buildChallenge, challengeProgress, summaryText,
    sanitizeDoneIds, sanitizeState, parseAqiInput, parseAirResponse, buildAirUrl, buildGeoUrl, toggleId,
  };
});