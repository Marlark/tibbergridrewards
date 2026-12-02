# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om två gånger, senast 2026-11-29 efter att prioriteringslistan byggts. `#12` är ett nuvarande nummer. `h#12` är ett nummer från serien mellan de två omnumreringarna. `g#12` är ett nummer från den äldsta serien. **Inget nummer i äldre kod är ett nuvarande nummer:** kod och commit-meddelanden före commit `b7bda5e` använder `g#`-serien, och det som kom i `b7bda5e`, `aa4d75e` och `648d717` använder `h#`-serien, även när de skriver bara `#` (se [Gamla nummer](#gamla-nummer)). Från commit `3b75ed4` används de nuvarande numren. Numren ligger sedan fast till nästa omnumrering.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Listorna från 2026-12-01 och 2026-12-02 (tre listor) är byggda (se [Klart](#klart)), men inte kontrollerade på Homey. Kontrollera dem där först: det kan hitta fel som går före allt annat. Prova helst över en midnatt med en pågående session, och över månadsskiftet 1 januari 2027. Ny lista 2026-12-02 (den fjärde), av det som är kvar. #47 och #53 togs bort från listan på din begäran och är inte med.

I föreslagen ordning: först det som har en tid, sedan små kort och felsökning som hjälper testare, sedan det som ger mest nytta men tar längre. Beskrivningen av varje idé står under sin rubrik nedan.

| Ordning | # | Idé | Värde | Insats | Varför nu |
|---|---|---|---|---|---|
| 1 | 14 | **Årssammanfattning** | ★ | S | Året byter om en månad (1 januari 2027). Samma mönster som dag- och månadskorten, så det är litet att bygga, och det ska finnas före årsskiftet. |
| 2 | 10 | **Åtgärdskort "Uppdatera nu"** | ★ | S | Hjälper vid felsökning: hämtar batteriets uppgifter direkt och återansluter om anslutningen hänger. Bra för testare före testgruppen (#58). |
| 3 | 19 | **Session pågått i X minuter** | ★ | S | Litet kort som kan t.ex. skjuta upp diskmaskinen under långa sessioner. Samma mönster som kortet för tyst period. |
| 4 | 12 | **Veckosammanfattning** | ★ | S | Samma mönster som dag och månad, och jämförelsen med förra veckan finns att bygga på (`lib/comparison.js`). |
| 5 | 27 | **Bilens laddplan (det som är kvar)** | ★★ | M | Widgeten finns. Kvar: värdet "Laddar 22:46–04:30" på bilen och kort inför planerad laddning. Planen läses redan var 10:e minut. |
| 6 | 44 | **HTTP som reserv** | ★★ | M | Om WebSocketen inte går att få upp (brandvägg eller proxy) fortsätter siffrorna komma. Fliken *Anslutning* visar nu hur ofta det händer, vilket ger underlag. |
| 7 | 5 | **Bästa tiderna på dygnet** | ★★ | M | Mönster per timme ur historiken: när bilen gör mest nytta inkopplad. Historiken har data nu. |
| 8 | 6 | **Kalendervy** | ★★ | M | Dagarna som rutor, färgade efter ersättning. Helger, säsong och dagar utan inkopplad bil syns direkt. |

**Det bara du kan göra:** kontrollen på Homey, skärmbilderna (#56, kvar, och #57) och testgruppen (#58), när en testversion kan publiceras.

**Inte med än:**
- **Väntar på batteriets kWh:** #33 och #38–#41. Prova först kWh-kontrollen mot ett riktigt batteri.
- **Går inte att prova på det här kontot:** #23 och #28 behöver en bil vars laddnivå Tibber kan läsa. #25 ändrar på Tibber-kontot och måste provas mot en riktig bil.

**Hör ihop:** testarna (#56 och #58) och batteriets kWh (provningen av kWh-kontrollen styr #33, #38 och #39–#41).

---

## Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 5 | **Bästa tiderna på dygnet** | ★★ | M | Mönster per timme ur historiken: när sessionerna kommer och vad de ger. Visar när bilen gör mest nytta inkopplad. |
| 6 | **Kalendervy** | ★★ | M | Dagarna som rutor i ett rutnät, färgade efter ersättning. Mönster som helger, säsong och dagar utan inkopplad bil syns direkt. |
| 7 | **Valfri period** | ★ | S | Välj från- och till-datum och få summa, sessioner och tid, t.ex. för ett kvartal eller sommaren. Räknas ur dagssummorna. |
| 8 | **Räkna om med andra antaganden** | ★★ | M | Ändra slitage eller laddeffekt på historiksidan och se nettot räknas om. Kräver att energi och priser sparas per session. |

## Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 9 | **Milstolpar** | ★ | S | "Totalt intjänat passerade 5 000 kr". Samma logik som tröskelkorten, för totalen. |
| 10 | **Åtgärdskort "Uppdatera nu"** | ★ | S | Hämtar batteriets uppgifter direkt och återansluter om anslutningen hänger. Bra vid felsökning. |
| 12 | **Veckosammanfattning** | ★ | S | Flödeskort söndag kväll med veckans summa, sessioner och jämförelse med förra veckan. Samma mönster som dag och månad. |
| 13 | **Ny ersättning registrerad** | ★ | S | Trigger när `rewardCurrentMonth` ökar, med token för ökningen i kr. Risk för brus: värdet ändras vid ungefär varannan uppdatering under en session. |
| 14 | **Årssammanfattning** | ★ | S | Flödeskort 1 januari: "2026: 4 210 kr på 812 sessioner". Samma mönster som dag- och månadskorten. |
| 16 | **Diagram som bildtoken** | ★★ | M | Veckodiagrammet eller batteriplanen som bild-token i dags- och månadskorten. Kan skickas vidare med Telegram, Pushover eller e-post från ett flöde. |
| 18 | **Semesterläge** | ★ | S | Åtgärdskort och inställning som pausar larmen om att bilen eller hemmet inte är tillgängligt. Statistiken fortsätter som vanligt. |
| 19 | **Session pågått i X minuter** | ★ | S | Trigger när en pågående session passerar *X* minuter. Kan t.ex. skjuta upp diskmaskinen under långa sessioner. |

## Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 23 | **Kort för bilens laddnivå** | ★ | S | Kort som "bilen under 30 %". Laddnivån visas redan när Tibber har den (via `vehicleState`, se Klart). Räckvidd kan läggas till om Tibber skickar den: API-kartan 2026-11-29 gav 0 för båda bilarna, som Tibber inte har kontakt med (`canReadLevel: false`), så det går inte att prova på det här kontot. |
| 25 | **Avgångstid och smart laddning från Homey** | ★★ | M | Åtgärdskort "Sätt bilens avgångstid på <dag> till 07:30" och "Slå på/av smart laddning", via samma `setVehicleSettings` som kortet för laddnivå (nycklarna `offline.vehicle.departureTimes.<dag>` och `…smartCharging.isEnabled`, med en `online.`-variant för uppkopplade bilar i Home Assistant-integrationen). Kan t.ex. följa kalendern. Måste provas mot en riktig bil. API-kartan 2026-11-29: nycklarna `offline.vehicle.departureTimes.<dag>` och `offline.vehicle.smartCharging.isEnabled` finns på bilarna. Att skriva dem är inte provat. Ändrar på Tibber-kontot, så den behöver skydd, tester och granskning, som bytet av bil på laddboxen. |
| 27 | **Bilens laddplan** | ★★ | M | **Byggt** (se Klart): widgeten *Bilens laddplan*. **Kvar:** värdet "Laddar 22:46–04:30" på bilen och kort inför planerad laddning. Tibber ger planerade laddperioder med start, stopp, laddnivå före och efter, kWh, kostnad och Grid Rewards (`vehicle.charging.days.periods`). Bara det som ligger framåt finns; avslutade perioder försvinner enligt Donkie/better-tibber. Under körningen 2026-11-29 hade en av två bilar en plan. |
| 28 | **Säkrare villkor för kortet för laddnivå** | ★★ | S | Tibber har fältet `battery.canReadLevel`, som säger om Tibber kan läsa bilens laddnivå. Det kan vara ett säkrare villkor för "Sätt bilens laddnivå" än dagens kontroll av om Tibber har kontakt med bilen (`isAlive`). Bara sett som `false`, för två bilar utan kontakt. Donkie/better-tibber använder det så. |

## Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 32 | **Inställbart uppdateringsintervall** | ★ | S | Batteriets intervall i inställningarna (2, 5 eller 10 min) i stället för fasta 5 minuter. Kortare ger färskare värden, längre ger färre anrop till Tibber. |
| 33 | **Batteriets brytpunkt** | ★★ | M | Visa lägsta ersättning som lönar sig just nu, t.ex. "minst 1,90 kr/kWh", ur spotpris och slitage. Kräver att kWh-kontrollen (h#36 under Klart) har gett svar för ett riktigt batteri. |

## Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 35 | **Kompakt widget** | ★ | S | Enradsvariant: "● Levererar · 12,40 kr idag". För små dashboards och telefonens startskärm. |
| 36 | **Alla hem i en widget** | ★ | S | Ett läge i statuswidgeten som summerar alla hem, för den som har t.ex. villa och stuga. |

## Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 37 | **Elpriset som sammanhang** | ★★ | M | Spotpriset finns nu med personlig token (se Klart). Kvar: "Grid Rewards täckte 8 % av elkostnaden". API-kartan 2026-11-29: appens API ger månadens förbrukning (`consumptionAnalysisItems`) och månadens kostnad (`consumptionGizmoData.cost`) utan personlig token. Kontrollera om kostnaden innehåller nätavgifter, och om det finns värden per dag. |
| 38 | **Effektavgift i nettot** | ★★ | S | Lönsamheten är byggd (se Klart). Inställning för effektavgift: påtvingad laddning under en topptimme kan höja den, och då blir nettot för högt. |
| 39 | **Kort när sessionens netto är klart** | ★★ | S | Batteriets netto kommer några minuter efter "session slutade", så det kan inte vara en token i det kortet. Ett eget kort behövs. |
| 40 | **Säkrare när batteriets energi är slutlig** | ★★ | S | Kontrollera med `[REC-BATTERY]` hur sent Tibber skickar en kvarts energi (antagandet är två minuter). Samma värde för sista kvarten i två hämtningar vore ett säkrare tecken. Verifiera kWh-enheten först (h#36 under Klart). |
| 41 | **Netto per dygn kring midnatt** | ★★ | M | Nettot jämförs med dygnet då sessionen började: en urladdning kl. 23:30 jämförs därför med en kvällstopp som redan har varit. En session över midnatt borde delas per dygn. |

## Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 44 | **HTTP som reserv** | ★★ | M | Om WebSocketen inte går att få upp på länge (t.ex. brandvägg eller proxy som stoppar WebSocket): hämta statusen via vanlig HTTP var 5:e minut. Sämre upplösning, men siffrorna fortsätter komma. |
| 47 | **Kontroll av tidszon** | ★ | S | Varning om Homeys tidszon skiljer sig från hemmets i Tibber. Fel tidszon byter dygn vid fel tid, så idag, dagssummor och rekord förskjuts. Om Tibbers API anger hemmets tidszon måste kollas. |

## Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 53 | **Demoläge** | ★★ | M | Spelar upp en anonymiserad inspelning i stället för att ansluta till Tibber. Hjälper Athoms granskare och nya användare utan Grid Rewards att se hur appen fungerar. Inspelning och uppspelning finns redan i `tools/`. |
| 56 | **Exempelflöden i README** | ★★ | S | **Byggt** (se Klart): fem exempel i text och de två kort som saknades. **Kvar:** skärmbilder, som måste tas på din Homey. |
| 57 | **Skärmbilder till App Store** | ★★ | S | Riktiga skärmbilder av enheter, widgets och historiksidan till appens sida i Homey App Store. |
| 58 | **Testgrupp på Homey Community** | ★★ | S | Tråden finns: [community.homey.app/t/162451](https://community.homey.app/t/162451). Publicera en testversion och be om testare där. Fler hem ger fler okända koder och riktiga inspelningar, t.ex. med bilar som Tibber bara ser via laddboxen och andra batterimärken. |

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 70. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 59 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |

---

## Klart

Byggt 2026-11-17 (detaljer i [CHANGELOG.md](../CHANGELOG.md)):

- **Rätt siffror:** vänta in Tibbers avräkning när en session slutar
- **Enheter:** bil och batteri som egna enheter; husbatteriets besparing, aktivitet och planerade laddning
- **Statistik:** senaste session, sessioner och leveranstid per dag och månad; sessionshistorik på appens inställningssida
- **Flow-kort:** dagssammanfattning; månadsrapport; tröskelkort; ej tillgänglig länge; villkor "status är …"
- **Visning:** översatta orsaker; bilens/batteriets orsak på hemmet; dashboard-widget; anslutningsstatus i enhetens inställningar; valuta från Tibber
- **Språk:** norska, danska, tyska och nederländska (g#16); bör granskas av modersmålstalare före publicering
- **Stabilitet:** larm när Tibbers API ändras; rätt `compatibility` (`>=12.3.0`); färre skrivningar till Homey (1 502 → 404 per dygn)

Byggt 2026-11-20:

- **Flow-kort:** larm när smart styrning stängs av, och villkor "smart styrning är på" (g#3)
- **Batteriet:** uppgifterna hämtas ca 10 s efter att Grid Rewards-statusen ändras i stället för upp till 5 min senare (g#27)
- **Batteriet:** kurva över planerad laddnivå och planerad laddning/urladdning till slutet av i morgon, på appens inställningssida och som widget (g#15)
- **Visning:** widget för senaste 7 dagarna (g#8)
- **Data:** historik och dagssummor sparas per hem i appen och överlever att hemmets enhet läggs till igen (g#20)
- **Data:** export av sessioner och dagssummor som CSV från appens inställningssida, att ladda ner eller kopiera (g#10)
- **Stabilitet:** en inloggning och en WebSocket per Tibber-konto, delad av kontots hem (g#22)
- **Bilen och batteriet:** intjänat idag, denna månad och totalt på bilens och batteriets enheter, och kortet "session slutade" per enhet. Varje session förs till enheten som levererade under den.
- **Bilen och batteriet:** sessioner och leveranstid idag och denna månad (g#66), andel av månadens intjäning (g#67), egen ikon vid parning (g#71) och rekord med Flow-kort (g#73)
- **Statistik:** tillgänglig idag i procent, för hemmet (g#30) och för bilen och batteriet (g#68)
- **Historiksidan:** kolumn och filter för vilken bil eller vilket batteri som levererade, också i CSV-exporten (g#69); rekord för hemmet och varje enhet
- **Flow-kort:** nytt rekord för bästa dag, bästa session och längsta session, på hemmet (g#31) och på bilen och batteriet (g#73)

Byggt 2026-11-21:

- **Bilen:** påminnelse om inkoppling vid vald tid, med notis och Flow-kort (g#74)
- **Bilen:** koll mot laddboxen via åtgärdskortet "Laddboxen säger att bilen är …"; varning och Flow-kort när laddboxen säger inkopplad men Tibber inte ser bilen på 10 min (g#72). Byggt med ett Flow-kort i stället för att läsa andra appars enheter, som kräver behörigheten `homey:manager:api`.
- **Batteriet:** timmar som batteriet laddat/laddat ur för Grid Rewards, prisstyrning och sol idag (g#29), och kWh laddat och urladdat idag (g#48); kortet "Batteriets dag" efter midnatt; tabell på historiksidan. kWh bygger på att Tibber anger effekt (W) per kvart, vilket inte är verifierat; batterisvaret spelas in som `[REC-BATTERY]` under `homey app run` för att kunna kontrollera det.
- **Siffror:** ersättning igår som eget värde, en trappa per dag i Insights (g#24); uppskattad ersättning under pågående session, från snittet per minut för samma orsak (g#44); tid för senaste uppdateringen i widgeten, och som valbart värde på hemmet (g#57)
- **Historiksidan:** sessioner och ersättning per orsak för den här och förra månaden (g#17); Tibbers avräkning per session, t.ex. "+0,10 kr · 40 s", också i CSV-exporten (g#56)
- **Optimering:** widgetarna uppdateras direkt via händelser från appen i stället för att fråga var 30–60 s; det som sparas per hem ligger i `lib/HomeStore.js`; enheter hittas på ett ställe; datumformat återanvänds; färre skrivningar (ca 500 per dygn)

Byggt 2026-11-23:

- **Bilen:** bilens eget läge från Tibber (`vehicleState`) på samma WebSocket: laddnivå i % när Tibber har den, och om Tibber har kontakt med bilen eller bara ser den via laddboxen.
- **Bilen:** åtgärdskortet "Sätt bilens laddnivå i Tibber till … %" för bilar som Tibber inte har kontakt med (g#85). Skickas med `setVehicleSettings` och nyckeln `offline.vehicle.batteryLevel`, bara vid ändring och högst var 5:e minut. Kortet vägrar med ett tydligt meddelande om Tibber har kontakt med bilen eller inte har sagt något än. Avgångstider och smart laddning: se #25.

Byggt 2026-11-24:

- **Spotpris:** valfri personlig token (developer.tibber.com) på hemmet; dagens och morgondagens priser hämtas varje timme från Tibbers officiella API, och *Spotpris nu* visas på hemmet. Steg 1 av g#87; en felaktig token avvisas direkt i inställningarna.
- **Lönsamhet (g#87):** nettot per session, ersättning minus kostnad: laddning kostar skillnaden mot dygnets billigaste timmar, batteriets urladdning kostar vad energin hade varit värd vid dygnets dyraste timmar plus slitage, bilen räknas med uppskattad energi (minuter × laddeffekt) vid överskott och som gratis vid brist. *Netto denna månad*, *Lönsamma sessioner (%)* och *Lönsamt denna månad* på hemmet, netto och andel på bil och batteri, netto per session på historiksidan och i CSV. Inställningar för slitage och laddeffekt på bil och batteri. Kräver token; batteriets kWh är ännu inte verifierade.

Byggt 2026-11-25:

- **Lönsamhet:** rätt netto för sessioner över midnatt (g#88). Gårdagens priser sparas, och batteriets energi hämtas minst sex timmar bakåt. Batteriets netto väntar tills dess data är hämtad minst två minuter efter sessionens sista kvart, oftast cirka fem minuter. De två minuterna är ett antagande om när Tibbers siffra är slutlig. Saknas priser eller energi efter tre timmar räknas inget netto, i stället för ett för högt. Kvarten efter sessionen räknas inte längre med.

Byggt 2026-11-28 (version 0.4.0):

- **Bilen:** vilken laddbox Tibber har valt bilen på, som värde och villkor, och åtgärdskortet "Välj den här bilen på laddboxen" för när Tibber väljer fel bil. Bytet är provat mot Tibber med `tools/charger-select.js`. Själva kortet är inte provat på Homey än, och inte med två riktiga bilar.
- **Bilen:** säkrare med två eller fler bilar: tydligare varningar, en laddnivå som inte kunde skickas provas igen, och bilens inställningar visar senast skickad nivå.

Byggt 2026-11-29, före prioriteringslistan:

- **Kartlägg API:t (h#43):** `tools/api-map.js` provar fält i Tibbers app-API, bara med läsfrågor. Körd mot ett riktigt konto samma dag. Fältlistor (`__type`) gav fel, så bara de valda frågorna har svar. Resultaten står vid #3, h#7, #23, #25, h#36, #37, #27, h#66 och #28, och ledde till h#35.
- **Besparingen uppdelad (h#35):** *Batteribesparing* heter nu *… inkl. Grid Rewards* och har samma värde som förut. Batteriet visar också de två delarna för idag, veckan och månaden: besparing exkl. Grid Rewards och batteriets Grid Rewards enligt Tibber. Tibber ger ingen uppdelning i prisstyrning och sol. Inte provat på Homey än.

Byggt 2026-11-29, ur prioriteringslistan (inget är provat på Homey än):

- **Fel: gårdagens batteribesparing (h#66):** en period som Tibber skickar utan siffror visas som "-", inte 0. En period som saknas helt i svaret behåller sitt värde.
- **Kontroll av kWh (h#36):** med batteriets kapacitet i inställningarna jämförs laddnivåns ändring med Tibbers energisiffror (W, Wh eller kWh per kvart). Bara en rapport i batteriets inställningar; inga siffror ändras. Inte provad mot ett riktigt batteri.
- **Senaste fel och stängningskod (h#48):** i hemmets inställningar, och senaste batterifel i batteriets.
- **Kopiera diagnostik (h#47):** knapp på inställningssidan, under *Export*, utan namn, ID:n eller e-post. Tar med okända batteriaktiviteter och laddstatusar (del av #46).
- **Bilens laddstatus (h#29):** *Laddstatus* och *Smart laddning i Tibber* på bilen, och ett kort när laddstatusen ändras. Kända koder: `charging` (gissad, inte sedd), `not_charging`, `disconnected`.
- **Månadsöversikt (h#7):** fliken *Per månad* med Tibbers summor (högst 36 månader, delade på batteri och bil) bredvid appens. En fråga per månad; äldre månader hämtas inte om.
- **Notistext (h#11):** token i sessionskorten (hem, bil och batteri) och i dagssammanfattningen.
- **Prognos (h#1):** snittet per dag hittills, med idag som hel dag, från den 3:e. Tom tills Tibber har nollställt månaden.
- **Månadsmål (h#4):** inställning på hemmet, andel som värde, stapel i widgeten och flödeskort en gång per månad, från den 3:e.

Byggt 2026-11-30 (inte kontrollerat på Homey än):

- **Bilens inkopplingstid (#22):** *Inkopplad idag* (timmar) och *Intjänat per inkopplad timme* på bilen, båda i Insights. Per timme räknas på avslutade dagar de senaste 30 dagarna. Dagskortet har *Bilar inkopplade (h)* (summan över bilarna) och *Notistext* nämner varje bil.
- **Uppskattad missad ersättning (#1):** *Missat idag (uppskattning)* på hemmet och *Missad ersättning* i dagskortet. Timmar då **ingen** bil är inkopplad × bilarnas ersättning per timme då någon bil var tillgänglig, de senaste 14 dagarna. Hemmets status används inte, eftersom batteriet håller hemmet tillgängligt också när bilen är urkopplad. Orsaken vägs in så att bara urkopplad tid räknas. Tid då bilen är borta räknas med. Har ett hem flera bilar som kan laddas samtidigt blir siffran för låg.
- **Båda:** visas först efter minst 3 hela dagar (observerade i minst 20 timmar) och 12 timmar att räkna på. Dagskortet visar inget för en dag som observerats i mindre än 20 timmar.
- **Batteriets driftläge:** *Driftläge* på batteriet, ett kort när det ändras och ett villkor. *Smart styrning på* följer nu läget, eftersom Tibbers fält för smart läge inte följde inställningen. Åtgärdskortet "Sätt batteriets driftläge till …" ändrar inställningen på Tibber-kontot. Skrivningen är provad mot ett riktigt batteri med `tools/battery-mode.js`; själva kortet är inte kört på Homey än.

Byggt 2026-12-01:

- **Fel: "idag" kunde visa hela förra månaden (#4):** en sänkning efter midnatt den 1:a räknas som Tibbers nollställning bara om den nya månadssumman är det som tjänats in sedan förra uppdateringen (enligt totalsumman, med 1 kr marginal), eller om summan mer än halverades utan att totalsumman sjönk. Annars är den en korrigering. En saknad totalsumma räknas som oförändrad. Regeln fungerar oavsett om en korrigering också sänker totalsumman. Marginalen och halveringen är valda, inte mätta. Underlag: det riktiga månadsskiftet 2026-12-01 gav 0 kr kl. 00:06:35 med oförändrad totalsumma. Ingen riktig korrigering har setts, så felet och rättningen är bara provade med påhittade värden. Loggen visar varje sänkning och hur den tolkades. Kvar som litet eller osannolikt fel: en sänkning till högst 1 kr räknas alltid som nollställning, liksom en korrigering till under hälften som inte sänker totalsumman. Kommer korrigeringen i dygnets första uppdatering visar månadskortet summan före korrigeringen.
- **Bilens laddplan, widgeten (del av #27, inte kontrollerad på Homey än):** kurva över planerad laddnivå, en rad per laddperiod, mål och avresetid. Läses var 10:e minut, bara läsning. Linjen mellan en periods start och slut är en uppskattning. Byggd på en enda sedd plan.

Byggt 2026-12-01, ur prioriteringslistan (inget är provat på Homey än, och de två felen bara med påhittade värden):

- **Fel: missad nollställning (#60):** en nollställning känns igen även när månadssumman inte har sjunkit: totalsumman har då ökat med hela den nya månadssumman, och mer än månadssumman har ökat (1 kr marginal). Båda totalsummorna måste finnas. Efter mer än ett dygn utan data börjar "idag" på 0 vid nollställningen (utom den 1:a), i stället för att visa hela månaden. Det gäller också när summan har sjunkit.
- **Fel: session över nollställningen (#61):** sessionen behåller det den tjänat in före nollställningen.
- **Okända koder och typer (#46):** även okända statustyper och orsakskoder sparas (högst 20 per enhet). *Okända koder* visas i enheternas inställningar och finns i *Kopiera diagnostik*. En kod som appen har lärt sig tas bort vid nästa start.
- **Exempelflöden (del av #56):** fem exempel i README, och korten *Månadsmålet nåddes* och *Bilens laddstatus ändrades* i listan. Skärmbilderna är kvar.
- **Batteriets aktivitet (#30):** villkoret *Batteriets aktivitet är …* och kortet *Batteriet började ladda ur för Grid Rewards*. Senaste aktiviteten sparas över en omstart. Villkoret jämför koder; #31 byggdes senare samma dag.
- **Inkopplad sedan (#24):** ett värde på bilen, *Inkopplad/urkopplad sedan*, i stället för två där ett alltid är tomt. Det får en tid bara för en ändring som appen har sett; annars "-". En ändring under ett avbrott i anslutningen får tiden då anslutningen kom tillbaka.
- **Jämförelse med förra månaden (#2):** i statuswidgeten från den 3:e: månaden till och med igår mot lika många dagar förra månaden (efter en kortare månad räknas på båda sidor högst så många dagar som den hade). Idag räknas inte, eftersom en del av en dag mot en hel skulle se ut som en nedgång. Månadskortet har *Notistext* som jämför hela månaderna. Båda sidor räknas ur appens dagssummor, och bara när alla dagar finns. Saknas en dag (t.ex. Homey avstängd) visas ingen jämförelse.

Byggt 2026-12-01, efter prioriteringslistan (inget är provat på Homey än, och de två felen bara med påhittade värden och fel):

- **Aktivitet uppdelad i typ och orsak (#31):** värdena *Aktivitetstyp* och *Aktivitetens orsak* på batteriet, två tokens på de två aktivitetskorten och två villkor. Typen läses ur kodens början (Charging, Discharging, Idle), annars "-". Orsaken läses ur ord i koden (GridRewards, Price, Solar), annars *Annat*. Utan aktivitet från Tibber visas "-" och villkoren svarar nej.
- **Fel: "idag" efter ett uppehåll (#62):** har inget kommit på mer än ett dygn börjar "idag" om från första nya summan (utom den 1:a efter en månad som slutade på 0 kr). Gränsen är ungefär ett dygn (tiden sparas på timmen när), eller att två datum skiljer. Summan finns kvar i månaden, men hamnar inte på någon dag. En dag då Homey var avstängd sparas inte alls; det gäller även en dag då appen var igång men frånkopplad (#64, byggt senare samma dag). Att Tibber sällan är tyst länge bygger på en inspelning där det längsta glappet var 25 minuter. Kvar: ett kortare uppehåll över midnatt räknas fortfarande till den nya dagen.
- **Fel: misslyckad skrivning (#63):** en misslyckad skrivning av ett värde loggas och resten körs. Statistik och Flow-kort körs även om något annat i uppdateringen misslyckas, och ett kort som misslyckas stoppar inte nästa. Värdet skrivs igen vid nästa ändring. Kvar (litet): går det inte att spara appens räknare och appen startar om före nästa lyckade sparning, kan samma session komma två gånger i historiken och i Flow-korten.

Byggt 2026-12-01, efter det (inget är provat på Homey än, och allt bara med påhittade värden):

- **Fel: en dag utan data sparades som 0 kr (#64):** en dag utan en enda summa från Tibber sparas inte och får inget dagskort; *Ersättning igår* blir tom. Efter ett avbrott på ungefär ett dygn märks sista dagen före och dagen då datan kommer tillbaka som ofullständiga. Jämförelsen, *Missat idag* och *Intjänat per inkopplad timme* hoppar över dem. Veckowidgeten och CSV visar deras siffror. Antagandet att Tibber alltid skickar något under ett dygn bygger på en inspelning av ett hem.
- **Fel: väntande session efter ett avbrott (#65):** har den väntat 3 minuter avslutas den med det den hade, innan nya siffror räknas. Samma regel som timern.
- **Valt: bilens "idag" räknas som hemmets.** En session över midnatt ger varje dag och månad sin del. Bilen får delen före midnatt vid dagsbytet, så den kommer med i bilens dag, rekord och *Intjänat per inkopplad timme*. Sessionskortet, historiken, sessionsrekorden och totalen har hela sessionen, och antalet sessioner räknas den dag sessionen avslutas, som på hemmet. Hittat på vägen: timern för avräkningen kunde köras före dagsbytet; nu byts dagen först. Sänker Tibber summan efter att bilen fått sin del, tas mellanskillnaden tillbaka från bilens månad och total; avslutade dagar står kvar, som på hemmet. Granskningen hittade det felet i första versionen. Det en pågående session tjänar efter midnatt den 1:a men före Tibbers nollställning hamnar bara i bilens total. Kvar (litet): bilens och hemmets "idag" kan ändå skilja lite efter en korrigering, när Tibbers sista betalning kommer mer än 3 minuter efter sessionen (oftast cirka 40 sekunder), och när en session slutar mellan midnatt och nollställningen.
- **Valt: regeln om halverad månadssumma är kvar.** En missad nollställning stoppar prognos, mål och månadskort en hel månad. Det omvända felet ger fel "idag" en enda dag, och ingen så stor korrigering har setts.

Byggt 2026-12-02, ur prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Kontrollerat: första höjningen i en session (#67):** i den enda riktiga inspelningen (209 uppdateringar, 9 sessionsstarter) kom ingen höjning av månadssumman i samma uppdatering som en session började. Koden är därför **inte ändrad**. En sådan höjning kan också vara Tibbers sena betalning för en tidigare session, så att räkna den till den nya sessionen vore lika ofta fel. Det realistiska fallet är första uppdateringen efter ett avbrott, när sessionen började under avbrottet; det är provat i testerna för #52.
- **Tester för nätverksstrul (#52):** samma meddelande två gånger, en äldre månadssumma efter en nyare, omstart mellan sessionens slut och avräkningen (med och utan avräkning), avbrott under en session, och en inloggning som slutar fungera under avräkningen. Inget nytt fel hittades; alla gick igenom.
- **Vanliga frågor (#55):** fliken *Frågor* på inställningssidan med 8 frågor, på sex språk. Visas också utan hem.
- **Inspelning från inställningssidan (#48):** *Spela in i 24 timmar* under *Export*. Varje uppdatering anonymiseras när den kommer (`lib/anonymize.js`, delad med `tools/anonymize-recording.js`), och en uppdatering som ändå innehåller ett id, e-post, lösenord eller token tas bort och räknas. Samma JSON-rader som `tools/extract-recording.js`, så `tools/replay.js` läser dem. Högst 3 000 rader eller 400 kB; sparas högst var 2:a minut, och sluttiden överlever en omstart. Bara hemmets status spelas in, inte batteriets svar eller bilens läge. Namn som användaren gett (förutom `shortName`) kontrolleras inte. Verktyget kopierar nu bara `t`, `tz` och `status`.
- **Säkerhetskopia (#42):** *Säkerhetskopia* under *Export*: ladda ner, kopiera, och läs in genom att klistra in eller välja fil, efter en bekräftelse. Allt som `HomeStore` sparar (historik, dagssummor, rekord, lönsamhet, orsaker, bilarnas intjäning, Tibbers månadssummor, bilens inkopplade tid). Inte med: dagens, sessionens och månadens löpande siffror, och inloggningen. Hela filen kontrolleras innan något skrivs; bara hem som finns på den här Homey läses in. En full lagring (400 dagar, 100 sessioner) är under 1 MB. Gränsen för storleken på en API-förfrågan i Homey är inte provad.
- **Lönsamhet i Flow (#21):** villkoren *Månaden är lönsam* (netto över 0, som värdet *Lönsamt denna månad*) och *Månadens netto är över X*, och kortet *Månadens netto blev negativt* (när det går från 0 eller mer till under 0, och igen efter en ökning; en gång per månad och omstart). Kräver token. Utan token, pris eller avslutad session ger villkoren ett tydligt fel.
- **Spotpris i Flow (#20):** villkoren *Spotpriset är under X* och *Den här timmen är bland de N billigaste idag*, och kortet *Morgondagens priser har kommit* (med lägsta, högsta och snittpris; en gång per dag, också efter omstart). Timmar jämförs med sitt snittpris, så det fungerar med kvartspriser; lika priser delar plats. Kräver token.
- **Varning vid tyst period (#15):** kortet *Ingen session på X dagar*. Räknas från sessionens slut (eller från den sista sessionen i historiken vid en ny installation), och först när hemmet har varit tillgängligt. Körs inte medan anslutningen är nere. En tröskel som passerats medan appen var stoppad körs inte i efterhand.

Byggt 2026-12-02, ur den andra prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Fel: öresavrundning när två bilar delar en session (#66):** bilarnas summor sparas nu exakta (6 decimaler) och avrundas vid visning. I ett prov med 1 000 påhittade delade sessioner à 0,01 kr fick varje bil 5,00 kr, där det förut blev 10,00 kr. Redan sparade summor ändras inte.
- **Bevakning av minnet (#51):** appen tar ett prov av minnet varje timme. Efter 12 timmar varnas det om det lägsta av de tre senaste värdena är minst 1,5 gånger och 30 MB över det lägsta av de tre första. Varningen är en logg och en notis, högst en i veckan. Värdet står i *Kopiera diagnostik*. Gränserna är valda, inte mätta, och provet sparas inte över en omstart.
- **Kom igång-koll i parningen (#54):** ett steg efter inloggningen som öppnar en kort anslutning och läser första uppdateringen för varje hem: bil eller batteri hittat, smart laddning eller smart läge på, och Grid Rewards aktivt. Hindrar aldrig parningen, och visar att ingen uppdatering kom på 20 sekunder. Sidan (`drivers/grid-reward/pair/checklist.html`) är **inte provad i riktig parning**; hur Homey visar en egen sida mellan inloggningen och listan av hem är inte verifierat. Hur Tibber anger "smart på" (`isSmartChargingEnabled`, `isSmartModeEnabled`) bygger på fälten i uppdateringarna; saknas de blir svaret "okänt", inte ett fel.
- **Anslutningsstatistik per dag (#49):** fliken *Anslutning* på inställningssidan: avbrott, ovanliga koder, längsta avbrott och tid utan anslutning per dag, de senaste 60 dagarna. Tid över midnatt delas på dagarna; längsta avbrottet räknas på dagen det började. En start utan tidigare anslutning räknas inte som ett avbrott. Misslyckade försök att ansluta igen räknas inte som nya avbrott (granskningen visade att ett avbrott på tre timmar annars gav ungefär 40), och kod 1005 (appen stänger själv) räknas inte som ovanlig. Med i säkerhetskopian och i diagnostiken (7 dagar).
- **Larm vid instabil anslutning (#43):** korten *Anslutningen till Tibber är instabil* (fler än X avbrott på en timme, en gång när antalet passeras) och *Tibber stängde anslutningen med en ovanlig kod* (alla koder utom 1000 och 1001). Räkningen börjar om vid en omstart av appen.
- **Tidslinjen utan flöden (#11):** inställningen *Skriv sessioner i tidslinjen* på hemmet (av som standard): varje avslutad session och dagens summa skrivs i Homeys tidslinje med samma text som korten. Månadsrapporten är inte med.

Byggt 2026-12-02, ur den tredje prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Tyst period: flera trösklar på en gång (#69):** efter en lång tystnad, när hemmet blir tillgängligt, körs bara flödet för det största antalet dagar som har passerat, inte alla på en gång. Tröskeln är hela dygn, så exakt en ligger inom det sista dygnet. En vanlig minut körs varje flöde vid sin tid. *Valt:* dagens beteende ("alla") var inte vad någon vill ha av en notis.
- **Laddboxens verkliga effekt (#26):** åtgärdskortet *Laddboxens effekt är X W* på bilen. Bilens netto räknar då på den effekten i stället för på inställningen *Laddeffekt*, så länge värdet är under ett dygn gammalt. Sparas högst en gång i timmen om det inte ändras. Effekten som gällde under en viss session sparas inte: nettot räknas med det värde som finns när det räknas.
- **Nollställ räknare (#50):** åtgärdskortet *Nollställ appens räknare* för *idag* eller *denna månad*: ersättning idag, dagens sessioner och minuter, och bilarnas och batteriernas idag eller månad börjar om från 0. Sessioner som redan finns i historiken, rekord, totalsummor och Tibbers månadssumma rörs inte. Dagens sparade summa, och månadens antal sessioner i månadsrapporten, får bara det som kommer efter nollställningen. En pågående session behåller hela sin ersättning, men bilen eller batteriet får bara det som kommer efter. Tröskelkortet "idag passerade X" kan köras igen. Granskningen hittade att det först inte var så (dagens summa, bilens dag och tröskelkorten blev fel); det är rättat och provat med påhittade värden.
- **Slumpad väntetid vid återanslutning (#45):** upp till en fjärdedel längre väntetid vid varje nytt försök. Inte för en tid som bestämts av koden (efter ett inloggningsfel).
- **Spotpris i batteriplanen (#34):** en streckad linje över hela höjden, från dygnets lägsta till högsta pris i planen, på inställningssidan och i widgeten, med förklaring. Bara med personlig token och minst två priser. Skalan visas inte i diagrammet; lägsta och högsta står i verktygstipset.
- **Total nytta idag (#3):** värdet *Nytta idag* på hemmet: ersättningen idag plus batteriernas egen besparing idag. Ersättningen har redan batteriets Grid Rewards (den är Tibbers summa för hemmet), så bara besparingen *exkl.* Grid Rewards läggs till. Bilar bidrar inte. Skrivs högst var 15:e minut, och direkt vid ett dagsbyte eller när batteriet har fått nya siffror. Batteriets besparing kommer från batteriets svar var 5:e minut och kan efter midnatt vara gårdagens tills nästa svar.
- **Batteriets plan i Flow (#29):** kortet *Batteriet är planerat att ladda/ladda ur om X minuter* (en gång, när tiden passerar X; efter en omstart minns appen bara tiden) och villkoret *Planerad laddnivå kl. H är över L %* (nästa gång klockan visar H, i dag eller i morgon). Villkoret ger ett tydligt fel när planen inte är känd.
- **Storleken på en återställning (#68):** återställningen skickas nu i delar om 40 kB, så den beror inte på hur stor förfrågan Homey tar emot. Servern samlar delarna (högst 100, högst 3 pågående, de gamla tas bort efter 5 minuter), kontrollerar hela texten och skriver först då. Provad bara med påhittade data.

---

## Gamla nummer

Idéer som var öppna eller parkerade vid omnumreringen 2026-11-29. De som har byggts eller tagits bort sedan dess är märkta:

| Nu | Förra (h#) | Äldst (g#) |
|---|---|---|
| #1 (byggd) | h#2 | g#2 |
| #2 (byggd) | h#3 | g#5 |
| #3 | h#5 | g#12 |
| #4 (byggd) | h#71 | – |
| #5 | h#6 | g#4 |
| #6 | h#8 | g#36 |
| #7 | h#9 | g#60 |
| #8 | h#10 | g#95 |
| #9 | h#12 | g#7 |
| #10 | h#13 | g#9 |
| #11 | h#14 | g#13 |
| #12 | h#15 | g#18 |
| #13 | h#16 | g#21 |
| #14 | h#17 | g#37 |
| #15 | h#18 | g#39 |
| #16 | h#19 | g#46 |
| #17 (borttagen) | h#20 | g#47 |
| #18 | h#21 | g#54 |
| #19 | h#22 | g#59 |
| #20 | h#23 | g#91 |
| #21 | h#24 | g#92 |
| #22 (byggd) | h#25 | g#38 |
| #23 | h#26 | g#49 |
| #24 (byggd) | h#27 | g#65 |
| #25 | h#28 | g#86 |
| #26 | h#30 | g#93 |
| #27 | h#65 | – |
| #28 | h#67 | – |
| #29 | h#31 | g#14 |
| #30 (byggd) | h#32 | g#25 |
| #31 (byggd) | h#33 | g#26 |
| #32 | h#34 | g#50 |
| #33 | h#37 | g#94 |
| #34 | h#38 | g#96 |
| #35 | h#39 | g#42 |
| #36 | h#40 | g#53 |
| #37 | h#41 | g#19 |
| #38 | h#42 | g#87 |
| #39 | h#68 | – |
| #40 | h#69 | – |
| #41 | h#70 | – |
| #42 | h#45 | g#97 |
| #43 | h#46 | g#33 |
| #44 | h#49 | g#76 |
| #45 | h#50 | g#77 |
| #46 (byggd) | h#51 | g#78 |
| #47 | h#52 | g#79 |
| #48 | h#53 | g#80 |
| #49 | h#54 | g#81 |
| #50 | h#55 | g#82 |
| #51 | h#56 | g#83 |
| #52 | h#57 | g#84 |
| #53 | h#58 | g#41 |
| #54 | h#59 | g#52 |
| #55 | h#60 | g#58 |
| #56 | h#61 | g#62 |
| #57 | h#62 | g#63 |
| #58 | h#63 | g#64 |
| #59 | h#64 | g#23 |

Byggda eller sammanslagna idéer behåller sitt h#-nummer. De som också har ett g#-nummer: h#1 (g#1), h#4 (g#11), h#7 (g#35), h#11 (g#6), h#29 (g#90), h#35 (g#55), h#36 (g#89), h#43 (g#51), h#44 (g#61), h#47 (g#40), h#48 (g#75).

Sammanslagna före första omnumreringen: g#28 ingår i #46, g#32 ingår i h#48, g#43 ingår i #29, g#70 ingår i h#11. g#34 och g#45 valdes bort. Mellan omnumreringarna slogs h#44 ihop med h#7, och h#42 delades i det som nu är #38 och #39–#41. Idéer som byggdes före första omnumreringen har kvar sina g#-nummer under [Klart](#klart).
