# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna numrerades om 2026-11-29. `#12` är ett nytt nummer. `g#12` är ett gammalt nummer. Kodkommentarer, tester och commit-meddelanden från före omnumreringen använder de gamla numren (se [Gamla nummer](#gamla-nummer)). Numren ligger sedan fast till nästa omnumrering.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Inget just nu: hela listan från 2026-11-29 är byggd (se [Klart](#klart)). Det som återstår för dem är att prova på Homey, se nedan.

**Hör ihop:** felsökningen (#46, #51, #53, #54; #54 ger underlag till #46), månaden (#3), bilens inkoppling (#2, #25, #27) och batteriet (provningen av kWh-kontrollen styr #37, #42 och #68–#70).

## Före publicering

Arbete som inte är nya idéer. Läget 2026-11-29:

- [ ] Prova kortet "Välj den här bilen på laddboxen" och värdet *Vald på laddbox* på Homey. Två riktiga bilar är inte provade.
- [ ] Prova batteriets nya värden på Homey: de två delarna ska tillsammans bli totalen.
- [ ] Prova det som byggdes ur prioriteringslistan 2026-11-29 på Homey: batteriets besparing visar "-" när Tibber inte har någon siffra för idag, bilens *Laddstatus* och dess kort, *Prognos denna månad*, månadsmålet med widgetens stapel, fliken *Per månad* (jämför några månader med Tibber-appen), *Notistext* i korten, *Senaste fel* och *Senaste stängning* i inställningarna, och *Kopiera diagnostik* (läs igenom texten).
- [ ] Prova kontrollen av batteriets kWh (g#89, #36) med ett riktigt batteri: ange kapaciteten och vänta tills laddnivån har ändrats minst 20 procentenheter under ett dygn. Kontrollen för hand mot `[REC-BATTERY]` gick inte att göra, för det finns ingen inspelad batteridag. Tills ett riktigt svar finns är batteriets kWh och netto inte verifierade.
- [ ] Granska de sista rättningarna i bytet av bil på laddboxen en gång till.
- [ ] Uppdatera App Store-texterna (`README.txt` och de fem språkversionerna) med det som har tillkommit, och att batteriets besparing inkluderar Grid Rewards.
- [ ] Låt någon språkgranska norska, danska, tyska och nederländska.
- [ ] Sätt versionsnummer för det som står under *Unreleased* i [CHANGELOG.md](../CHANGELOG.md), också i `.homeychangelog.json`.

---

## Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 2 | **Uppskattad missad ersättning** | ★★★ | M | När bilen är urkopplad eller hemmet ej tillgängligt: timmar × snittet per timme. "Du missade ca 4 kr idag." Visar vad det kostar att inte koppla in. Hänger ihop med #25. Sessionerna kommer ojämnt, så siffran är grov och måste visas som en uppskattning. #25 och #27 ger underlag. |
| 3 | **Jämförelse med förra månaden** | ★★ | S | "+12 % mot samma datum förra månaden" i widget och månadsrapport. Dagssummorna sparas redan i ca ett år. |
| 5 | **Total nytta idag** | ★★ | S | Grid Rewards och batteriets besparing ihop: "Idag: 16,64 kr intjänat + 3,21 kr sparat". Ett värde på hemmet och i dagssammanfattningen. **Obs:** appens *Batteribesparing* är Tibbers totalsumma, och i den ingår redan batteriets Grid Rewards. Att lägga ihop den med Grid Rewards räknar batteriets del två gånger. Använd i så fall batteriets värden *exkl. Grid Rewards* (se #35 under Klart). |

## Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 6 | **Bästa tiderna på dygnet** | ★★ | M | Mönster per timme ur historiken: när sessionerna kommer och vad de ger. Visar när bilen gör mest nytta inkopplad. |
| 8 | **Kalendervy** | ★★ | M | Dagarna som rutor i ett rutnät, färgade efter ersättning. Mönster som helger, säsong och dagar utan inkopplad bil syns direkt. |
| 9 | **Valfri period** | ★ | S | Välj från- och till-datum och få summa, sessioner och tid, t.ex. för ett kvartal eller sommaren. Räknas ur dagssummorna. |
| 10 | **Räkna om med andra antaganden** | ★★ | M | Ändra slitage eller laddeffekt på historiksidan och se nettot räknas om. Kräver att energi och priser sparas per session. |

## Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 12 | **Milstolpar** | ★ | S | "Totalt intjänat passerade 5 000 kr". Samma logik som tröskelkorten, för totalen. |
| 13 | **Åtgärdskort "Uppdatera nu"** | ★ | S | Hämtar batteriets uppgifter direkt och återansluter om anslutningen hänger. Bra vid felsökning. |
| 14 | **Tidslinjen utan flöden** | ★★ | S | Inställning "Skriv sessioner i tidslinjen": varje avslutad session och dagens summa i Homeys tidslinje, utan egna flöden. |
| 15 | **Veckosammanfattning** | ★ | S | Flödeskort söndag kväll med veckans summa, sessioner och jämförelse med förra veckan. Samma mönster som dag och månad. |
| 16 | **Ny ersättning registrerad** | ★ | S | Trigger när `rewardCurrentMonth` ökar, med token för ökningen i kr. Risk för brus: värdet ändras vid ungefär varannan uppdatering under en session. |
| 17 | **Årssammanfattning** | ★ | S | Flödeskort 1 januari: "2026: 4 210 kr på 812 sessioner". Samma mönster som dag- och månadskorten. |
| 18 | **Varning vid tyst period** | ★★ | S | Flödeskort när hemmet varit tillgängligt men inte fått någon session på *X* dagar. Fångar att Tibber slutat skicka sessioner eller att avtalet ändrats. |
| 19 | **Diagram som bildtoken** | ★★ | M | Veckodiagrammet eller batteriplanen som bild-token i dags- och månadskorten. Kan skickas vidare med Telegram, Pushover eller e-post från ett flöde. |
| 20 | **Testkort "Simulera session"** | ★★ | S | Åtgärdskort som skickar en påhittad session (start och slut med summa) genom korten, så att notisflöden kan testas utan att vänta på en riktig session. |
| 21 | **Semesterläge** | ★ | S | Åtgärdskort och inställning som pausar larmen om att bilen eller hemmet inte är tillgängligt. Statistiken fortsätter som vanligt. |
| 22 | **Session pågått i X minuter** | ★ | S | Trigger när en pågående session passerar *X* minuter. Kan t.ex. skjuta upp diskmaskinen under långa sessioner. |
| 23 | **Spotpris i Flow** | ★★ | S | Spotpriset finns som värde men utan egna kort: "Spotpriset är under X", "Nu är en av dygnets N billigaste timmar" och "Morgondagens priser har kommit". |
| 24 | **Lönsamhet i Flow** | ★★ | S | Villkor "Lönsamt denna månad" och kort "Månadens netto blev negativt". Larm när Grid Rewards kostar mer än det ger. |

## Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 25 | **Bilens inkopplingstid** | ★★ | S | Timmar inkopplad per dag som värde med Insights och i dagskortet, och "kr per inkopplad timme". Visar hur mycket det lönar sig att koppla in. Hänger ihop med #2. |
| 26 | **Kort för bilens laddnivå** | ★ | S | Kort som "bilen under 30 %". Laddnivån visas redan när Tibber har den (via `vehicleState`, se Klart). Räckvidd kan läggas till om Tibber skickar den: API-kartan 2026-11-29 gav 0 för båda bilarna, som Tibber inte har kontakt med (`canReadLevel: false`), så det går inte att prova på det här kontot. |
| 27 | **Inkopplad sedan** | ★★ | S | Värden "Inkopplad sedan 18:42" och "Urkopplad sedan 07:09" på bilen. Visar hur länge bilen stått utan att öppna Insights. |
| 28 | **Avgångstid och smart laddning från Homey** | ★★ | M | Åtgärdskort "Sätt bilens avgångstid på <dag> till 07:30" och "Slå på/av smart laddning", via samma `setVehicleSettings` som kortet för laddnivå (nycklarna `offline.vehicle.departureTimes.<dag>` och `…smartCharging.isEnabled`, med en `online.`-variant för uppkopplade bilar i Home Assistant-integrationen). Kan t.ex. följa kalendern. Måste provas mot en riktig bil. API-kartan 2026-11-29: nycklarna `offline.vehicle.departureTimes.<dag>` och `offline.vehicle.smartCharging.isEnabled` finns på bilarna. Att skriva dem är inte provat. Ändrar på Tibber-kontot, så den behöver skydd, tester och granskning, som bytet av bil på laddboxen. |
| 30 | **Laddboxens verkliga effekt** | ★★ | S | Åtgärdskort "Laddboxens effekt är X W". Bilens netto räknas då på verklig effekt i stället för en fast inställning på 11 kW. |
| 65 | **Bilens laddplan** | ★★ | M | Som batteriets plan: Tibber ger bilens planerade laddperioder med start, stopp, laddnivå före och efter, kWh, kostnad och Grid Rewards (`vehicle.charging.days.periods`). Värdet "Laddar 22:46–04:30" och kort inför planerad laddning. Bara det som ligger framåt finns; avslutade perioder försvinner enligt Donkie/better-tibber. Under körningen 2026-11-29 hade en av två bilar en plan. |
| 67 | **Säkrare villkor för kortet för laddnivå** | ★★ | S | Tibber har fältet `battery.canReadLevel`, som säger om Tibber kan läsa bilens laddnivå. Det kan vara ett säkrare villkor för "Sätt bilens laddnivå" än dagens kontroll av om Tibber har kontakt med bilen (`isAlive`). Bara sett som `false`, för två bilar utan kontakt. Donkie/better-tibber använder det så. |

## Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 31 | **Batteriets plan i Flow** | ★★ | M | Ur planen som redan hämtas: trigger "Batteriet laddar/laddar ur om X minuter" och villkor "planerad laddnivå kl. 17 är över 80 %". Kan styra annan förbrukning efter batteriets plan. |
| 32 | **Villkor för batteriets aktivitet** | ★★ | S | Villkor "Batteriets aktivitet är …" med rullgardin över de kända koderna, och ett kort "Batteriet började ladda ur för Grid Rewards". Idag finns bara det generella "aktiviteten ändrades". |
| 33 | **Aktivitet uppdelad i typ och orsak** | ★★ | S | Koderna följer ett mönster: *Charging/Discharging/Idle* + *ForGridRewards/AtLowPrice/WithSolar…*. Två värden, "Laddar/Laddar ur/Vilar" och "Grid Rewards/Pris/Sol", förenklar flöden, och en ny okänd kod hamnar ändå rätt i typ. |
| 34 | **Inställbart uppdateringsintervall** | ★ | S | Batteriets intervall i inställningarna (2, 5 eller 10 min) i stället för fasta 5 minuter. Kortare ger färskare värden, längre ger färre anrop till Tibber. |
| 37 | **Batteriets brytpunkt** | ★★ | M | Visa lägsta ersättning som lönar sig just nu, t.ex. "minst 1,90 kr/kWh", ur spotpris och slitage. Kräver att kWh-kontrollen (#36 under Klart) har gett svar för ett riktigt batteri. |
| 38 | **Spotpris i batteriplanen** | ★★ | S | Visa priset bakom kurvan för planerad laddnivå. Då syns varför batteriet laddar eller laddar ur vid en viss tid. |

## Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 39 | **Kompakt widget** | ★ | S | Enradsvariant: "● Levererar · 12,40 kr idag". För små dashboards och telefonens startskärm. |
| 40 | **Alla hem i en widget** | ★ | S | Ett läge i statuswidgeten som summerar alla hem, för den som har t.ex. villa och stuga. |

## Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 41 | **Elpriset som sammanhang** | ★★ | M | Spotpriset finns nu med personlig token (se Klart). Kvar: "Grid Rewards täckte 8 % av elkostnaden". API-kartan 2026-11-29: appens API ger månadens förbrukning (`consumptionAnalysisItems`) och månadens kostnad (`consumptionGizmoData.cost`) utan personlig token. Kontrollera om kostnaden innehåller nätavgifter, och om det finns värden per dag. |
| 42 | **Effektavgift i nettot** | ★★ | S | Lönsamheten är byggd (se Klart). Inställning för effektavgift: påtvingad laddning under en topptimme kan höja den, och då blir nettot för högt. |
| 68 | **Kort när sessionens netto är klart** | ★★ | S | Batteriets netto kommer några minuter efter "session slutade", så det kan inte vara en token i det kortet. Ett eget kort behövs. |
| 69 | **Säkrare när batteriets energi är slutlig** | ★★ | S | Kontrollera med `[REC-BATTERY]` hur sent Tibber skickar en kvarts energi (antagandet är två minuter). Samma värde för sista kvarten i två hämtningar vore ett säkrare tecken. Verifiera kWh-enheten först (#36 under Klart). |
| 70 | **Netto per dygn kring midnatt** | ★★ | M | Nettot jämförs med dygnet då sessionen började: en urladdning kl. 23:30 jämförs därför med en kvällstopp som redan har varit. En session över midnatt borde delas per dygn. |
| 45 | **Säkerhetskopia av historiken** | ★★ | M | Exportera och importera historik, dagssummor och rekord som en fil. Idag försvinner allt om appen avinstalleras eller om man byter Homey. |

## Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 46 | **Larm vid instabil anslutning** | ★ | S | Flödeskort när anslutningen brutits fler än *X* gånger på en timme, eller när koden är något annat än 1000/1001. Fångar problem innan data saknas. Använder stängningskoden från #48. |
| 49 | **HTTP som reserv** | ★★ | M | Om WebSocketen inte går att få upp på länge (t.ex. brandvägg eller proxy som stoppar WebSocket): hämta statusen via vanlig HTTP var 5:e minut. Sämre upplösning, men siffrorna fortsätter komma. |
| 50 | **Slumpad väntetid vid återanslutning** | ★ | S | Jitter på återanslutningen, så att inte alla Homeys ansluter exakt samtidigt när Tibber startar om sin server. Snällt mot Tibber och minskar risken att bli strypt. |
| 51 | **Okända koder och typer synliga** | ★★ | S | Delvis byggt (#47 under Klart): okända batteriaktiviteter och laddstatusar sparas och kommer med i *Kopiera diagnostik*. Kvar: övriga typer, orsakskoder och fält, och att visa dem i enhetens inställningar. Hela idén: Samla allt okänt Tibber skickar: batteriaktiviteter, statustyper (`GridReward…`), orsakskoder och fält. Visa dem i enhetens inställningar ("Okända koder: …") med tips om att rapportera dem, och logga dem. Tidig varning om att API:t håller på att ändras, och användare utan `homey app run` kan hjälpa till. |
| 52 | **Kontroll av tidszon** | ★ | S | Varning om Homeys tidszon skiljer sig från hemmets i Tibber. Fel tidszon byter dygn vid fel tid, så idag, dagssummor och rekord förskjuts. Om Tibbers API anger hemmets tidszon måste kollas. |
| 53 | **Inspelning från inställningssidan** | ★★ | M | Knapp "Spela in i 24 timmar" som sparar rådata i appen, anonymiserar den och gör den möjlig att kopiera. Användare utan `homey app run` kan då bidra med riktiga data, t.ex. andra bilar och batterier. Hänger ihop med #63. |
| 54 | **Anslutningsstatistik per dag** | ★ | S | Återanslutningar, längsta avbrott och tid utan anslutning per dag på historiksidan. Visar om ett problem är nytt eller funnits länge, och ger underlag till #46. |
| 55 | **Nollställ räknare** | ★ | S | Åtgärdskort eller inställning som nollställer dagens och månadens räknare om de blivit fel, t.ex. efter en ovanlig korrigering från Tibber. Historik och rekord lämnas orörda. |
| 56 | **Bevakning av minnet** | ★ | S | Logga appens minnesanvändning en gång i timmen och varna om den växer över tid. Homey Pro begränsar appars minne, och historik, rekord och dagssummor växer långsamt. |
| 57 | **Tester för nätverksstrul** | ★★ | M | Tester för det som är svårt att se i vardagen: anslutningen bryts mitt i en session, token går ut under avräkningen, Tibber skickar samma meddelande två gånger eller i fel ordning, Homey startas om mellan sessionens slut och avräkningen. |

## Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 58 | **Demoläge** | ★★ | M | Spelar upp en anonymiserad inspelning i stället för att ansluta till Tibber. Hjälper Athoms granskare och nya användare utan Grid Rewards att se hur appen fungerar. Inspelning och uppspelning finns redan i `tools/`. |
| 59 | **Kom igång-koll i parningen** | ★★ | M | Ett sista parningssteg med checklista: smart laddning på, bil eller batteri hittat, Grid Rewards aktivt. Fångar de vanligaste orsakerna till att inget händer. |
| 60 | **Vanliga frågor i appen** | ★★ | S | Liten FAQ på inställningssidan: varför 0 kr, varför summan ändras efter en session, vad "ej tillgänglig" betyder, hur man byter lösenord. |
| 61 | **Exempelflöden i README** | ★★ | S | Tre till fem färdiga flöden med skärmbilder: notis när en session slutar, larm när bilen inte är inkopplad, månadsbesked. |
| 62 | **Skärmbilder till App Store** | ★★ | S | Riktiga skärmbilder av enheter, widgets och historiksidan till appens sida i Homey App Store. |
| 63 | **Testgrupp på Homey Community** | ★★ | S | Tråden finns: [community.homey.app/t/162451](https://community.homey.app/t/162451). Publicera en testversion och be om testare där. Fler hem ger fler okända koder och riktiga inspelningar, t.ex. med bilar som Tibber bara ser via laddboxen och andra batterimärken. |

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 71. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 64 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |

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
- **Bilen:** åtgärdskortet "Sätt bilens laddnivå i Tibber till … %" för bilar som Tibber inte har kontakt med (g#85). Skickas med `setVehicleSettings` och nyckeln `offline.vehicle.batteryLevel`, bara vid ändring och högst var 5:e minut. Kortet vägrar med ett tydligt meddelande om Tibber har kontakt med bilen eller inte har sagt något än. Avgångstider och smart laddning: se #28.

Byggt 2026-11-24:

- **Spotpris:** valfri personlig token (developer.tibber.com) på hemmet; dagens och morgondagens priser hämtas varje timme från Tibbers officiella API, och *Spotpris nu* visas på hemmet. Steg 1 av g#87; en felaktig token avvisas direkt i inställningarna.
- **Lönsamhet (g#87):** nettot per session, ersättning minus kostnad: laddning kostar skillnaden mot dygnets billigaste timmar, batteriets urladdning kostar vad energin hade varit värd vid dygnets dyraste timmar plus slitage, bilen räknas med uppskattad energi (minuter × laddeffekt) vid överskott och som gratis vid brist. *Netto denna månad*, *Lönsamma sessioner (%)* och *Lönsamt denna månad* på hemmet, netto och andel på bil och batteri, netto per session på historiksidan och i CSV. Inställningar för slitage och laddeffekt på bil och batteri. Kräver token; batteriets kWh är ännu inte verifierade.

Byggt 2026-11-25:

- **Lönsamhet:** rätt netto för sessioner över midnatt (g#88). Gårdagens priser sparas, och batteriets energi hämtas minst sex timmar bakåt. Batteriets netto väntar tills dess data är hämtad minst två minuter efter sessionens sista kvart, oftast cirka fem minuter. De två minuterna är ett antagande om när Tibbers siffra är slutlig. Saknas priser eller energi efter tre timmar räknas inget netto, i stället för ett för högt. Kvarten efter sessionen räknas inte längre med.

Byggt 2026-11-28 (version 0.4.0):

- **Bilen:** vilken laddbox Tibber har valt bilen på, som värde och villkor, och åtgärdskortet "Välj den här bilen på laddboxen" för när Tibber väljer fel bil. Bytet är provat mot Tibber med `tools/charger-select.js`. Själva kortet är inte provat på Homey än, och inte med två riktiga bilar.
- **Bilen:** säkrare med två eller fler bilar: tydligare varningar, en laddnivå som inte kunde skickas provas igen, och bilens inställningar visar senast skickad nivå.

Byggt 2026-11-29, ur prioriteringslistan (inget är provat på Homey än):

- **Fel: gårdagens batteribesparing (#66):** en period som Tibber skickar utan siffror visas som "-", inte 0. En period som saknas helt i svaret behåller sitt värde.
- **Kontroll av kWh (#36):** med batteriets kapacitet i inställningarna jämförs laddnivåns ändring med Tibbers energisiffror (W, Wh eller kWh per kvart). Bara en rapport i batteriets inställningar; inga siffror ändras. Inte provad mot ett riktigt batteri.
- **Senaste fel och stängningskod (#48):** i hemmets inställningar, och senaste batterifel i batteriets.
- **Kopiera diagnostik (#47):** knapp på inställningssidan, under *Export*, utan namn, ID:n eller e-post. Tar med okända batteriaktiviteter och laddstatusar (del av #51).
- **Bilens laddstatus (#29):** *Laddstatus* och *Smart laddning i Tibber* på bilen, och ett kort när laddstatusen ändras. Kända koder: `charging` (gissad, inte sedd), `not_charging`, `disconnected`.
- **Månadsöversikt (#7):** fliken *Per månad* med Tibbers summor (högst 36 månader, delade på batteri och bil) bredvid appens. En fråga per månad; äldre månader hämtas inte om.
- **Notistext (#11):** token i sessionskorten (hem, bil och batteri) och i dagssammanfattningen.
- **Prognos (#1):** snittet per dag hittills, med idag som hel dag, från den 3:e. Tom tills Tibber har nollställt månaden.
- **Månadsmål (#4):** inställning på hemmet, andel som värde, stapel i widgeten och flödeskort en gång per månad, från den 3:e.

Byggt tidigare 2026-11-29:

- **Kartlägg API:t (#43):** `tools/api-map.js` provar fält i Tibbers app-API, bara med läsfrågor. Körd mot ett riktigt konto samma dag. Fältlistor (`__type`) gav fel, så bara de valda frågorna har svar. Resultaten står vid #5, #7, #26, #28, #36, #41, #65, #66 och #67, och ledde till #35.
- **Besparingen uppdelad (#35):** *Batteribesparing* heter nu *… inkl. Grid Rewards* och har samma värde som förut. Batteriet visar också de två delarna för idag, veckan och månaden: besparing exkl. Grid Rewards och batteriets Grid Rewards enligt Tibber. Tibber ger ingen uppdelning i prisstyrning och sol. Inte provat på Homey än.

---

## Gamla nummer

Öppna och parkerade idéer, gammalt → nytt:

| Gammalt | Nytt |
|---|---|
| g#1 | #1 |
| g#2 | #2 |
| g#4 | #6 |
| g#5 | #3 |
| g#6 | #11 |
| g#7 | #12 |
| g#9 | #13 |
| g#11 | #4 |
| g#12 | #5 |
| g#13 | #14 |
| g#14 | #31 |
| g#18 | #15 |
| g#19 | #41 |
| g#21 | #16 |
| g#23 | #64 |
| g#25 | #32 |
| g#26 | #33 |
| g#33 | #46 |
| g#35 | #7 |
| g#36 | #8 |
| g#37 | #17 |
| g#38 | #25 |
| g#39 | #18 |
| g#40 | #47 |
| g#41 | #58 |
| g#42 | #39 |
| g#46 | #19 |
| g#47 | #20 |
| g#49 | #26 |
| g#50 | #34 |
| g#51 | #43 |
| g#52 | #59 |
| g#53 | #40 |
| g#54 | #21 |
| g#55 | #35 |
| g#58 | #60 |
| g#59 | #22 |
| g#60 | #9 |
| g#61 | #44 |
| g#62 | #61 |
| g#63 | #62 |
| g#64 | #63 |
| g#65 | #27 |
| g#75 | #48 |
| g#76 | #49 |
| g#77 | #50 |
| g#78 | #51 |
| g#79 | #52 |
| g#80 | #53 |
| g#81 | #54 |
| g#82 | #55 |
| g#83 | #56 |
| g#84 | #57 |
| g#86 | #28 |
| g#87 | #42 |
| g#89 | #36 |
| g#90 | #29 |
| g#91 | #23 |
| g#92 | #24 |
| g#93 | #30 |
| g#94 | #37 |
| g#95 | #10 |
| g#96 | #38 |
| g#97 | #45 |

Sammanslagna före omnumreringen: g#28 ingår i #51, g#32 ingår i #48, g#43 ingår i #31, g#70 ingår i #11. g#34 och g#45 valdes bort. Efter omnumreringen har #44 slagits ihop med #7, och #42 har delats i #42 och #68–#70. Idéer som byggdes före omnumreringen har kvar sina gamla nummer under [Klart](#klart).
