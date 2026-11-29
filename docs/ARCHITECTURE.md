# Architecture

Clean Air Quest is a static site with no build step.

| File | Role |
|---|---|
| `index.html` | Semantic markup and the Content-Security-Policy |
| `assets/css/main.css` | Styles: light/dark, responsive, reduced motion, focus |
| `assets/js/core.js` | Pure logic: AQI bands, verdicts, audit scoring, challenge, input parsing, URL building, storage sanitising |
| `assets/js/app.js` | UI layer: reads inputs, calls `core.js`, renders, talks to Open-Meteo |
| `test/core.test.js` | Unit tests plus static checks for accessibility, security and code style |

## Data flow
1. The person enters an AQI (or loads it live) and ticks who is at home.
2. `app.js` passes that state to `core.js`, which returns verdicts, scores and tasks as plain data.
3. `app.js` renders the data with text-only DOM helpers.
4. State is saved to `localStorage`; on load it is passed through `sanitizeState` first.

## Design decisions
- **Logic separated from DOM** so it is fast to test and easy to reason about.
- **Plain data in, plain data out** from `core.js`: functions never mutate their inputs.
- **No colours in JS:** bands expose an `id`, and CSS decides the colours (including dark mode).
- **Defensive by default:** every value from storage or the network is validated before use.
- **Privacy:** nothing leaves the device except the live AQI and city lookup to Open-Meteo.