# Contributing

Thanks for helping families breathe cleaner. Keep changes small and tested.

## Set up
1. Install Node 18 or newer.
2. Run `npm test` to check everything passes.
3. Open `index.html` in a browser, or run `npm start` and visit http://localhost:8000.

## Rules of the codebase
- Put logic in `assets/js/core.js` (no DOM access) and cover it with a test in `test/core.test.js`.
- Put page code in `assets/js/app.js`. Build elements with `h()`; never use `innerHTML`.
- Document every named function with a short JSDoc comment (a test enforces this).
- Keep health advice general and cautious. Do not add medical claims.
- Keep the Content-Security-Policy strict: no inline scripts or styles.

## Pull requests
Describe what changed and why, and confirm `npm test` passes.