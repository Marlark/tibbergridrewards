# Släpplista

Gå igenom listan i ordning före varje ny version. Bocka av varje steg. Ett steg som hoppas över ska ha en skriven orsak.

## 1. Bestäm vad som kommer med

- [ ] Alla grenar som ska med är sammanslagna med `main`. Arbetskatalogen är ren (utom `.claude/`, som aldrig committas).
- [ ] Välj versionsnummer: ny funktion eller ändrat beteende = mittsiffran (0.6.0 → 0.7.0), bara rättelser = sista siffran.
- [ ] Gå igenom [idébanken](IDEBANK.md): vilka punkter under *Kvar att kontrollera själv på Homey* och *Efter bygget …* är fortfarande oprovade?

## 2. Versionsnummer och texter

Versionen ska vara samma på alla fyra ställen:

- [ ] `.homeycompose/app.json` (`version`). Redigera aldrig `app.json` i roten för hand.
- [ ] `package.json`
- [ ] `package-lock.json` (två ställen högst upp)
- [ ] `.homeychangelog.json`: en ny post med texten på alla sex språk (en, sv, no, da, de, nl). Texten är kort och riktad till användaren. Använd `compose-builder` för översättningarna.
- [ ] `CHANGELOG.md`: flytta rubrikerna under *[Unreleased]* till den nya versionen med datum, och lägg en tom *[Unreleased]* överst.

## 3. Kontroller

- [ ] `npm test`: alla tester passerar.
- [ ] `homey app validate --level publish`: godkänd. Detta bygger också om `app.json` från `.homeycompose/`.
- [ ] `git status`: `app.json` ska ha samma innehåll som `.homeycompose/` (radslutsändringar är bara brus).
- [ ] CI-flödet på GitHub (`.github/workflows/ci.yml`) är grönt efter push.

## 4. Vad som sägs till användaren

- [ ] Butikstexten (`README.txt` och `README.<språk>.txt`, samt `description` i `.homeycompose/app.json`) stämmer med vad appen gör nu. Antal widgetar, flödeskort och språk ska vara rätt.
- [ ] `README.md` och `CHANGELOG.md` säger inte att något är provat som inte är det. Allt som är oprovat på Homey står som *Not tried on Homey yet*.
- [ ] Inga löften om vinst: Tibber bestämmer ersättningen, och nettot är en uppskattning.
- [ ] Inget i texterna, loggarna eller exemplen innehåller namn, e-postadress, id eller gatunamn. Läs aldrig `recordings/tibber-token.txt`.

## 5. Släpp

Varje steg kräver ett uttryckligt ja från ägaren:

- [ ] Commit med versionsnumret som rubrik (t.ex. *Version 0.7.0*).
- [ ] Slå ihop till `main`.
- [ ] Push till GitHub.
- [ ] Publicering i Homey App Store (`homey app publish`) om det är dags för det.

## 6. Efteråt

- [ ] Installera versionen på din Homey (`homey app install`) och kör *Kopiera diagnostik*: inga nya fel, minnesraden visar en heap-siffra.
- [ ] Flytta provade punkter i idébanken från *Kvar att kontrollera* till *Klart* och skriv datumet.
