# Clean Air Quest – Urban Air Quality Assistant

Helps families beat winter smog with **low-emission routines** and **indoor air hacks**, turned into a seven-day family quest.

## The problem
In winter, smog traps pollution near the ground. Families see an AQI number but not what to change at home, especially with children, elderly members or asthma in the house.

## What it does
- **Today's rules:** live AQI by city or location (Open-Meteo, no API key) and go / take care / avoid verdicts for outdoor play, exercise, windows, masks and travel. Thresholds get stricter when children, elderly, respiratory or pregnant members are at home.
- **Home air audit:** 12 questions across kitchen, home air, health habits, travel and community give a Home Air Score, a score per area, and the three highest-impact fixes.
- **7-day quest:** five personalised fixes from the weakest areas, a family pledge and a retake, with points and a progress bar.
- **Myth busters** on plants, masks, ventilation and clear skies.
- Progress is saved on the device only and can be shared as text.

## Project structure
```
index.html              semantic page with strict Content-Security-Policy
assets/css/main.css     styles (light/dark, responsive, reduced motion)
assets/js/core.js       pure logic: bands, verdicts, scoring, challenge (unit-tested)
assets/js/app.js        UI layer: inputs, rendering, live data, storage
test/core.test.js       automated tests (logic + accessibility + security checks)
.github/workflows/ci.yml  runs the tests on every push
```

## Testing
Zero dependencies. Needs Node 18+.
```
npm test
```
The suite covers AQI bands and validation, household strictness, verdict monotonicity across AQI 0 to 500, audit scoring, priority ranking, challenge generation and progress, input sanitising, plus static checks for accessibility (language, landmarks, skip link, labels), security (CSP, no inline code, no innerHTML/eval, approved hosts only), CSS support for focus, dark mode and reduced motion, and repo size.

`npm run coverage` prints test coverage (about 99% of the logic). After `npm install`, `npm run lint` runs ESLint. See `docs/ARCHITECTURE.md` and `CONTRIBUTING.md` for how the code is organised.

## Security and privacy
- Content-Security-Policy allows only same-origin scripts and styles, and requests to Open-Meteo.
- The UI builds elements with text only, never HTML strings.
- Saved data is sanitised on load. Nothing is sent to any server except the live AQI lookup.

## Accessibility
Skip link, landmarks, labelled fields, radio groups with legends, live regions, visible focus, status icons beside colours, dark mode and reduced-motion support, keyboard operable.

## Run locally
Open `index.html`, or run `npm start` and visit http://localhost:8000.

## Live demo
<GitHub Pages link>

## Demo video
<unlisted YouTube or Drive link>

## AI assistance
Built with help from Claude (Anthropic) for planning, code, and tests. The app itself uses no Gen AI service; guidance is rule-based and runs in the browser.

## Limits
General guidance, not medical advice. Open-Meteo reports the US AQI scale, which is close to but not identical with India's CPCB scale.

## Roadmap
Hindi and regional languages, school and office modes, hourly forecast planning.