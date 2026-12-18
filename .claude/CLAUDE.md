## Homey Pro SDK v3 – Arbetsflöde
- **Utforska (Haiku):** Starta alltid `explorer` för att läsa in berörda drivrutiner och `.homeycompose/`-filer innan kod skrivs.
- **Konfiguration & Flow-kort (Haiku):** Delegera allt skapande/uppdatering av `.homeycompose/`-JSON och översättningar (`locales/en.json`, `locales/sv.json`) till `compose-builder`.
- **Implementation (Sonnet):** Skriv all TypeScript/JavaScript-logik i `app.js`, `driver.js`, `device.js` och API-klienter själv.
- **Validera (Haiku):** Kör alltid `homey-validator` efter ändringar i kod eller JSON för att verifiera att `homey app validate` passerar.
- **Granska (Opus):** Kör `homey-reviewer` innan större ändringar, parningsflöden (pairing) eller ny enhetslogik avslutas.

## Viktiga Homey-regler
- Redigera ALDRIG `app.json` i roten manuellt; den genereras automatiskt från `.homeycompose/`.
- Använd alltid `this.homey.setInterval` / `this.homey.setTimeout` i stället för Node.js globala timers så att Homey kan rensa dem vid omstart av appen.
