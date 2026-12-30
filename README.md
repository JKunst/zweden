# Reisplan Zweden

Een gedeeld reisplan met kaart en tabel, als statische site voor GitHub Pages.
Alle bestemmingen staan in [`data/reisplan.json`](data/reisplan.json).

## Wat het doet

- Kaart (OpenStreetMap) met genummerde etappes en de route in volgorde van datum
- Tabel met naam, datums, aantal nachten, soort, camping en notities, direct te bewerken
- Bestemmingen toevoegen via zoeken (Nominatim) of door op de kaart te tikken
- Punten verslepen om de locatie aan te passen
- Melding bij gaten of overlap tussen etappes
- Wijzigingen van de ander verschijnen binnen ongeveer 20 seconden

## GitHub Pages aanzetten

1. Ga in de repo naar **Settings → Pages**.
2. Kies bij *Build and deployment*: **Deploy from a branch**, branch `main`, map `/ (root)`.
3. Na een minuut staat de site op `https://jkunst.github.io/zweden/`.

Zonder token kan iedereen met de link het plan bekijken (de repo is publiek).

## Bewerken: een token per persoon

Bewerken gaat via de GitHub-API. Daarvoor heeft ieder een eigen fine-grained token nodig:

1. Ga naar **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. *Repository access*: **Only select repositories** → `JKunst/zweden`.
3. *Permissions → Repository permissions → Contents*: **Read and write**.
4. Kies een vervaldatum (bijvoorbeeld tot na de vakantie) en maak het token aan.
5. Plak het token op de site in het veld **GitHub-token** en klik op **Bewerken**.

Werkt je partner met een eigen GitHub-account, voeg die dan eerst toe als collaborator
(**Settings → Collaborators**), zodat die een token voor deze repo kan maken.

Het token blijft alleen in de browser (localStorage) en wordt nergens anders opgeslagen.
Zet het nooit in de repo. **Uitloggen** haalt het uit de browser.

## Hoe opslaan werkt

Elke wijziging is een commit op `data/reisplan.json`. De app haalt eerst de nieuwste
versie op, past de wijziging toe en schrijft die terug. Schreef iemand anders net
tegelijk, dan probeert de app het opnieuw op de nieuwe versie, zodat er niets verloren gaat.
De volledige geschiedenis staat in de commits.

## Lokaal draaien

```bash
python3 -m http.server 8000
# open http://localhost:8000
```
