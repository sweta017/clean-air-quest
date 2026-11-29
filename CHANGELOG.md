# Changelog

## 1.1.0
- Moved input parsing, URL building and storage sanitising into tested pure functions.
- Split the UI code into small documented functions.
- Added accessibility improvements: named sections, larger touch targets, `aria-invalid` and `aria-describedby` on the AQI field, theme colour.
- Added ESLint config, coverage script, contributing guide and architecture notes.
- Fixed a bug where an empty live-data value could be shown as AQI 0.

## 1.0.0
- First release: today's verdicts, home air audit, 7-day quest.