# Reisplan Zweden

Een gedeeld reisplan met kaart en tabel. De site draait op GitHub Pages,
de gegevens staan in een Google Sheet die via een Apps Script-web-app wordt gelezen en bijgewerkt.

## Wat het doet

- Kaart (OpenStreetMap) met genummerde etappes en de route in volgorde van datum
- Tabel met naam, datums, aantal nachten, soort, camping en notities, direct te bewerken
- Bestemmingen toevoegen via zoeken (Nominatim) of door op de kaart te tikken
- Punten verslepen om de locatie aan te passen
- Melding bij gaten of overlap tussen etappes
- Wijzigingen van de ander, ook die direct in de sheet, verschijnen binnen ongeveer 20 seconden

## 1. Google Sheet en Apps Script

1. Maak een nieuwe Google Sheet, bijvoorbeeld *Reisplan Zweden*.
2. Open **Extensies → Apps Script**. Vervang de inhoud van `Code.gs` door [`apps-script/Code.gs`](apps-script/Code.gs) en sla op.
3. Ga naar **Projectinstellingen (tandwiel) → Scripteigenschappen → Eigenschap toevoegen**:
   naam `EDIT_KEY`, waarde: een zelfgekozen code om te mogen bewerken.
4. Kies in de editor de functie **setup** en klik op **Uitvoeren**. Geef toestemming als Google erom vraagt.
   Dit maakt het tabblad *Reisplan* aan en vult de huidige route.
5. Klik op **Implementeren → Nieuwe implementatie → Type: Web-app**:
   - *Uitvoeren als*: **Ikzelf**
   - *Wie heeft toegang*: **Iedereen**
6. Kopieer de URL die eindigt op `/exec`.

Pas je later `Code.gs` aan, kies dan **Implementeren → Implementaties beheren → bewerken → Nieuwe versie**,
anders blijft de oude versie draaien.

## 2. De site koppelen

Zet de `/exec`-URL in [`config.js`](config.js):

```js
window.REISPLAN_API = 'https://script.google.com/macros/s/.../exec';
```

Commit en push.

## 3. GitHub Pages aanzetten

**Settings → Pages → Deploy from a branch**, branch `main`, map `/ (root)`.
De site staat dan op `https://jkunst.github.io/zweden/`.

## Bewerken

Vul op de site de code in (de waarde van `EDIT_KEY`) en klik op **Bewerken**.
De code blijft alleen in je browser. Iedereen met de link kan het plan bekijken;
alleen wie de code kent, kan het aanpassen. Je kunt ook gewoon in de Google Sheet zelf werken.

Een andere code nodig? Pas `EDIT_KEY` aan in de scripteigenschappen. Opnieuw implementeren is niet nodig.

## Lokaal draaien

```bash
python3 -m http.server 8000
# open http://localhost:8000
```
