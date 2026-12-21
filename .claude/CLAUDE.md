## Homey Pro SDK v3 – Arbetsflöde
- **Utforska (Haiku):** Starta `explorer` bara när det är oklart vilka filer som berörs. Är filerna kända (se Kodkarta), sök och läs dem själv.
- **Konfiguration & Flow-kort (Haiku):** Delegera allt skapande/uppdatering av `.homeycompose/`-JSON och översättningar (`locales/en.json`, `locales/sv.json`) till `compose-builder`.
- **Implementation (Sonnet):** Skriv all TypeScript/JavaScript-logik i `app.js`, `driver.js`, `device.js` och API-klienter själv.
- **Validera:** Efter ändringar i kod eller JSON, kör `homey app validate --level publish` och `npm test` direkt i terminalen. Starta ingen agent för det.
- **Granska (Opus):** Kör `homey-reviewer` bara innan parningsflöden (pairing) eller ny enhetslogik avslutas.

## Läs sparsamt
- Sök först (Grep), läs sedan bara de rader som behövs. Det gäller särskilt `device.js` (ca 2 400 rader per drivrutin), `driver.flow.compose.json`, `driver.compose.json` och `locales/*.json`.
- Läs inte `app.json` (genererad) eller `test/fixtures/` (stora inspelningar) i sin helhet.

## Kodkarta
- `drivers/grid-reward/` = hemmet, `drivers/flex-device/` = bil och batteri. Varje mapp har `device.js`, `driver.js`, `driver.compose.json` och `driver.flow.compose.json`.
- `lib/` = logik, mest rena funktioner med tester i `test/`. Varje fil börjar med en kommentar om vad den gör.
  - Tibber: `TibberAppClient.js`, `ConnectionPool.js`, `GridRewardSubscription.js` (WebSocket), `prices.js` (spotpriser), `battery.js`, `carPlan.js`, `chargers.js`
  - Sparad data: `HomeStore.js`, `history.js`, `periods.js`, `records.js`, `backup.js`, `csv.js`
  - Pengar: `RewardTracker.js`, `profit.js`, `flexEarnings.js`, `breakdown.js`, `recalc.js`
  - Delat mellan enheterna: `deviceUtils.js`, `minuteTick.js`
- `app.js` = appstart, `api.js` = API för inställningssidan `settings/index.html`.
- `widgets/<namn>/` = widgetar. `.homeycompose/capabilities/` = capabilities. `locales/` = 6 språk.
- `tools/` = hjälpskript för inspelning och felsökning. `Docs/` = idébank och släppchecklista.

## Viktiga Homey-regler
- Redigera ALDRIG `app.json` i roten manuellt; den genereras automatiskt från `.homeycompose/`.
- Använd alltid `this.homey.setInterval` / `this.homey.setTimeout` i stället för Node.js globala timers så att Homey kan rensa dem vid omstart av appen.
