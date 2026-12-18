# Släpplista

Gå igenom listan i ordning före varje ny version. Bocka av varje steg. Ett steg som hoppas över ska ha en skriven orsak.

## 1. Bestäm vad som kommer med

- [x] Alla grenar som ska med är sammanslagna med `main`. Arbetskatalogen är ren (utom `.claude/`, som aldrig committas).
- [x] Välj versionsnummer: ny funktion eller ändrat beteende = mittsiffran (0.6.0 → 0.7.0), bara rättelser = sista siffran.
- [x] Gå igenom [idébanken](IDEBANK.md): vilka punkter under *Kvar att kontrollera själv på Homey* och *Efter bygget …* är fortfarande oprovade?

## 2. Versionsnummer och texter

Versionen ska vara samma på alla fyra ställen:

- [x] `.homeycompose/app.json` (`version`). Redigera aldrig `app.json` i roten för hand.
- [x] `package.json`
- [x] `package-lock.json` (två ställen högst upp)
- [x] `.homeychangelog.json`: en ny post med texten på alla sex språk (en, sv, no, da, de, nl). Texten är kort och riktad till användaren. Använd `compose-builder` för översättningarna.
- [x] `CHANGELOG.md`: flytta rubrikerna under *[Unreleased]* till den nya versionen med datum, och lägg en tom *[Unreleased]* överst.

## 3. Kontroller

- [x] `npm test`: alla tester passerar.
- [x] `homey app validate --level publish`: godkänd. Detta bygger också om `app.json` från `.homeycompose/`.
- [x] `git status`: `app.json` ska ha samma innehåll som `.homeycompose/` (radslutsändringar är bara brus).
- [x] CI-flödet på GitHub (`.github/workflows/ci.yml`) är grönt efter push.

## 4. Vad som sägs till användaren

- [x] Butikstexten (`README.txt` och `README.<språk>.txt`, samt `description` i `.homeycompose/app.json`) stämmer med vad appen gör nu. Antal widgetar, flödeskort och språk ska vara rätt.
- [x] `README.md` och `CHANGELOG.md` säger inte att något är provat som inte är det. Allt som är oprovat på Homey står som *Not tried on Homey yet*.
- [x] Inga löften om vinst: Tibber bestämmer ersättningen, och nettot är en uppskattning.
- [x] Inget i texterna, loggarna eller exemplen innehåller namn, e-postadress, id eller gatunamn. Läs aldrig `recordings/tibber-token.txt`. (Kontrollerat 2026-12-18. Kvar med avsikt: författarens namn och e-post i `.homeycompose/app.json` och `LICENSE`, som Homey App Store kräver; testerna använder påhittade id:n och "Storgatan 1".)

## 5. Släpp

Varje steg kräver ett uttryckligt ja från ägaren:

- [x] Commit med versionsnumret som rubrik (t.ex. *Version 0.7.0*).
- [x] Slå ihop till `main`. (Grenen `idebank-cleanup` slogs ihop med `main` före versionscommiten, som gjordes direkt på `main`.)
- [x] Push till GitHub.
- [x] Publicering i Homey App Store (`homey app publish`) om det är dags för det. (Build 9 av 0.7.0 uppladdad 2026-12-18; inskickningen på utvecklarsidan görs av ägaren.)

## 6. Efteråt

- [x] Installera versionen på din Homey (`homey app install`). (Gjort 2026-12-18.)
- [x] Kör *Kopiera diagnostik*: inga nya fel, minnesraden visar en heap-siffra. (Version 0.7.1, 2026-12-18: heap 8 MB, inga problem, inga okända koder, 0 misslyckade avläsningar.)
- [ ] Flytta provade punkter i idébanken från *Efter bygget 2026-12-18* till *Klart* och skriv datumet, när de har provats på riktiga sessioner.
