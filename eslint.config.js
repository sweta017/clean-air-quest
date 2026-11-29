"use strict";

const browserGlobals = {
  window: "readonly", document: "readonly", localStorage: "readonly", navigator: "readonly",
  fetch: "readonly", AbortController: "readonly", HTMLInputElement: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly",
};
const nodeGlobals = { module: "writable", require: "readonly", __dirname: "readonly" };
const rules = { "no-undef": "error", "no-unused-vars": "error", eqeqeq: "error", "no-var": "error", "prefer-const": "error" };

module.exports = [
  { ignores: ["node_modules/"] },
  {
    files: ["assets/js/**/*.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "script", globals: { ...browserGlobals, ...nodeGlobals } },
    rules,
  },
  {
    files: ["test/**/*.js", "eslint.config.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "commonjs", globals: nodeGlobals },
    rules,
  },
];