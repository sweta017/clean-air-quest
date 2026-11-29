"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../assets/js/core.js");

const allAnswers = (value) => Object.fromEntries(C.QUESTIONS.map((q) => [q.id, value]));
const verdict = (aqi, household = [], id) => C.getVerdicts(aqi, household).find((v) => v.id === id);

// ---- AQI validation and bands
test("isValidAqi accepts 0 to 500 only", () => {
  for (const ok of [0, 1, 250.5, 500]) assert.ok(C.isValidAqi(ok), String(ok));
  for (const bad of [-1, 501, NaN, Infinity, "100", null, undefined]) assert.ok(!C.isValidAqi(bad), String(bad));
});
test("getBand maps boundaries to CPCB categories", () => {
  const expected = [[0, "good"], [50, "good"], [51, "satisfactory"], [100, "satisfactory"], [101, "moderate"], [200, "moderate"], [201, "poor"], [300, "poor"], [301, "verypoor"], [400, "verypoor"], [401, "severe"], [500, "severe"]];
  for (const [aqi, id] of expected) assert.equal(C.getBand(aqi).id, id, `AQI ${aqi}`);
});
test("getBand returns null for invalid input", () => {
  assert.equal(C.getBand(-5), null);
  assert.equal(C.getBand(NaN), null);
  assert.equal(C.getBand(900), null);
});
test("bands are ascending, unique and end at 500", () => {
  for (let i = 1; i < C.BANDS.length; i++) assert.ok(C.BANDS[i].max > C.BANDS[i - 1].max);
  assert.equal(new Set(C.BANDS.map((b) => b.id)).size, C.BANDS.length);
  assert.equal(C.BANDS.at(-1).max, 500);
});

// ---- household
test("normaliseHousehold keeps only known keys without duplicates", () => {
  assert.deepEqual(C.normaliseHousehold(["elderly", "x", "elderly", "children"]), ["children", "elderly"]);
  assert.deepEqual(C.normaliseHousehold("children"), []);
  assert.deepEqual(C.normaliseHousehold(null), []);
});
test("isSensitive and effectiveAqi shift thresholds", () => {
  assert.equal(C.isSensitive([]), false);
  assert.equal(C.isSensitive(["pregnant"]), true);
  assert.equal(C.effectiveAqi(100, []), 100);
  assert.equal(C.effectiveAqi(100, ["children"]), 175);
});

// ---- verdicts
test("getVerdicts returns five unique verdicts with text", () => {
  const v = C.getVerdicts(120, []);
  assert.equal(v.length, 5);
  assert.equal(new Set(v.map((x) => x.id)).size, 5);
  for (const x of v) for (const k of ["title", "status", "label", "advice"]) assert.ok(x[k]);
});
test("getVerdicts rejects invalid AQI", () => {
  assert.throws(() => C.getVerdicts(-1, []), RangeError);
  assert.throws(() => C.getVerdicts("50", []), RangeError);
});
test("clean air is ok for everything", () => {
  assert.ok(C.getVerdicts(40, []).every((v) => v.status === "ok"));
});
test("severe air stops play, exercise, windows, and needs a mask", () => {
  const v = C.getVerdicts(450, []);
  assert.ok(v.every((x) => x.status === "stop"));
  assert.match(verdict(450, [], "mask").advice, /N95/);
});
test("sensitive households get stricter verdicts at the same AQI", () => {
  assert.equal(verdict(130, [], "play").status, "care");
  assert.equal(verdict(130, ["children"], "play").status, "stop");
  assert.equal(verdict(60, [], "mask").status, "ok");
  assert.equal(verdict(60, ["elderly"], "mask").status, "care");
});
test("severity never decreases as AQI rises", () => {
  for (const household of [[], ["children"]]) {
    const prev = {};
    for (let aqi = 0; aqi <= 500; aqi += 5) {
      for (const v of C.getVerdicts(aqi, household)) {
        const s = C.SEVERITY[v.status];
        assert.ok(s >= (prev[v.id] ?? 0), `${v.id} at ${aqi}`);
        prev[v.id] = s;
      }
    }
  }
});

// ---- answers and scoring
test("sanitizeAnswers drops unknown ids and values", () => {
  const clean = C.sanitizeAnswers({ "cook-vent": "yes", bogus: "yes", seal: "maybe", __proto__: { idling: "yes" } });
  assert.deepEqual(clean, { "cook-vent": "yes" });
  assert.deepEqual(C.sanitizeAnswers(null), {});
  assert.deepEqual(C.sanitizeAnswers([1, 2]), {});
  assert.deepEqual(C.sanitizeAnswers("yes"), {});
});
test("scoreAudit: none, all yes, all no, all sometimes", () => {
  assert.deepEqual(C.scoreAudit({}), { score: 0, answered: 0, total: 12 });
  assert.equal(C.scoreAudit(allAnswers("yes")).score, 100);
  assert.equal(C.scoreAudit(allAnswers("no")).score, 0);
  assert.equal(C.scoreAudit(allAnswers("sometimes")).score, 50);
  assert.equal(C.scoreAudit(allAnswers("yes")).answered, 12);
});
test("scoreAudit: one heavy answer earns its weight share", () => {
  assert.equal(C.scoreAudit({ "clean-fuel": "yes" }).score, Math.round((10 / 82) * 100));
});
test("question data is consistent", () => {
  assert.equal(new Set(C.QUESTIONS.map((q) => q.id)).size, C.QUESTIONS.length);
  const areas = new Set(C.AREAS.map((a) => a.id));
  for (const q of C.QUESTIONS) { assert.ok(areas.has(q.area)); assert.ok(q.weight > 0); assert.ok(q.text && q.fix); }
});
test("areaScores covers every area and reflects answers", () => {
  const scores = C.areaScores({ "cook-vent": "yes", "clean-fuel": "yes" });
  assert.equal(scores.length, C.AREAS.length);
  assert.equal(scores.find((s) => s.area === "kitchen").percent, 100);
  assert.equal(scores.find((s) => s.area === "travel").percent, 0);
  assert.equal(scores.find((s) => s.area === "kitchen").answered, 2);
});
test("priorityFixes ranks by impact then question order", () => {
  assert.deepEqual(C.priorityFixes(allAnswers("no"), 3).map((f) => f.id), ["clean-fuel", "no-burn", "cook-vent"]);
});
test("priorityFixes ignores unanswered and fully good answers", () => {
  assert.deepEqual(C.priorityFixes({}), []);
  assert.deepEqual(C.priorityFixes(allAnswers("yes")), []);
  assert.equal(C.priorityFixes({ seal: "sometimes" })[0].gap, 3);
  assert.deepEqual(C.priorityFixes(allAnswers("no"), 0), []);
});
test("grade thresholds", () => {
  assert.equal(C.grade(100).id, "ready");
  assert.equal(C.grade(80).id, "ready");
  assert.equal(C.grade(79).id, "getting-there");
  assert.equal(C.grade(60).id, "getting-there");
  assert.equal(C.grade(59).id, "needs-work");
  assert.equal(C.grade(40).id, "needs-work");
  assert.equal(C.grade(39).id, "at-risk");
  assert.equal(C.grade(0).id, "at-risk");
});

// ---- challenge
test("buildChallenge always returns seven ordered tasks with unique ids", () => {
  for (const answers of [{}, allAnswers("no"), allAnswers("yes"), { seal: "no" }]) {
    const tasks = C.buildChallenge(answers);
    assert.equal(tasks.length, 7);
    assert.deepEqual(tasks.map((t) => t.day), [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(new Set(tasks.map((t) => t.id)).size, 7);
    assert.equal(tasks[5].id, "pledge");
    assert.equal(tasks[6].id, "retake");
  }
});
test("buildChallenge personalises from the weakest areas", () => {
  const tasks = C.buildChallenge(allAnswers("no"));
  assert.equal(tasks[0].id, "clean-fuel");
  assert.equal(tasks[0].points, 20);
  assert.ok(C.buildChallenge({}).slice(0, 5).every((t) => t.id.startsWith("bonus-")));
});
test("buildChallenge mixes fixes and bonus habits", () => {
  const tasks = C.buildChallenge({ seal: "no" });
  assert.equal(tasks[0].id, "seal");
  assert.ok(tasks[1].id.startsWith("bonus-"));
});
test("challengeProgress counts done tasks and points", () => {
  const tasks = C.buildChallenge(allAnswers("no"));
  assert.deepEqual(C.challengeProgress(tasks, []), { done: 0, total: 7, points: 0, percent: 0 });
  const p = C.challengeProgress(tasks, [tasks[0].id, "pledge", "unknown"]);
  assert.equal(p.done, 2);
  assert.equal(p.points, 20 + 15);
  assert.equal(p.percent, 29);
  assert.equal(C.challengeProgress(tasks, tasks.map((t) => t.id)).percent, 100);
  assert.equal(C.challengeProgress(tasks, null).done, 0);
  assert.equal(C.challengeProgress([], []).percent, 0);
});

// ---- share text
test("summaryText includes AQI, score and points when present", () => {
  const t = C.summaryText({ aqi: 320, score: 55, points: 30 });
  assert.match(t, /AQI is 320 \(Very poor\)/);
  assert.match(t, /55\/100 \(Needs work\)/);
  assert.match(t, /30 quest points/);
  assert.doesNotMatch(C.summaryText({ aqi: null, score: 90, points: 0 }), /AQI is|points/);
});

// ---- static checks on the shipped files
const root = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const html = read("index.html");
const appJs = read("assets", "js", "app.js");
const css = read("assets", "css", "main.css");

test("html: language, viewport, title, one h1, landmarks, skip link", () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  for (const tag of ["<header", "<nav", "<main", "<footer"]) assert.ok(html.includes(tag), tag);
  assert.match(html, /class="skip"/);
});
test("html: strict Content-Security-Policy, no inline script, style or handlers", () => {
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/);
  assert.doesNotMatch(html, /\sstyle=/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});
test("html: every form field has a label", () => {
  for (const id of ["aqi-input", "city-input"]) assert.match(html, new RegExp(`for="${id}"`));
  assert.match(html, /<fieldset[\s\S]*?<legend>/);
});
test("app.js: every $('id') exists in index.html", () => {
  const ids = [...appJs.matchAll(/\$\("([a-z-]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 10);
  for (const id of new Set(ids)) assert.match(html, new RegExp(`id="${id}"`), id);
});
test("security: no innerHTML, eval or document.write; only approved hosts", () => {
  assert.doesNotMatch(appJs, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/);
  const urls = appJs.match(/https:\/\/[^"'`\s)$]+/g) || [];
  for (const u of urls) assert.match(u, /^https:\/\/(air-quality-api|geocoding-api)\.open-meteo\.com/, u);
  assert.match(html, /connect-src https:\/\/air-quality-api\.open-meteo\.com https:\/\/geocoding-api\.open-meteo\.com/);
});
test("css: focus styles, reduced motion and dark mode are supported", () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
});
test("repo: stays well under 10 MB", () => {
  let total = 0;
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      if (name === ".git" || name === "node_modules") continue;
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      stat.isDirectory() ? walk(full) : (total += stat.size);
    }
  })(root);
  assert.ok(total < 10 * 1024 * 1024);
});