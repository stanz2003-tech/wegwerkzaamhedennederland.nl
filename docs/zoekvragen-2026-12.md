# Wat mensen googelen, en hoe onze pagina's daar nu antwoord op geven

Onderzoek van 24 december 2026, gebouwd tot en met 2 januari 2027, op verzoek van Stan ("uitzoeken wat mensen allemaal
googelen en onze pagina's veel specifieker antwoord laten geven", met als voorwaarde dat de site
niet vol tekst komt te staan).

---

## In het kort

Mensen zoeken heel precies: "is de A27 dicht dit weekend", "tot wanneer is de Merwedebrug dicht",
"mag ik er met de vrachtwagen langs". Het antwoord stond vaak wel op de pagina, maar ver naar
onderen, in een lange lijst. Soms was het te stellig of niet volledig.

Daarom zijn de pagina's **korter** geworden en staat het antwoord **bovenaan**. Er zijn geen nieuwe
soorten pagina's bij gekomen en geen extra lappen tekst.

## Wat er gemeten is

Search Console, de laatste drie maanden, bekeken op 24 december 2026, zoekopdrachten per onderwerp:

| Onderwerp | Klikken | Vertoningen | Doorklik |
|---|---|---|---|
| Snelweg (A) | 905 | 100.404 | 0,9% |
| Plaats | 5.211 | 66.547 | 7,8% |
| N-weg | 1.713 | 40.895 | 4,2% |
| Straat | 2.828 | 29.472 | 9,6% |
| Brug | 541 | 26.498 | 2,0% |
| Tunnel | 230 | 21.870 | 1,1% |

Google verbergt een groot deel van de zoekopdrachten, dus dit is een steekproef. Bij snelwegen,
bruggen en tunnels worden we vaak getoond en weinig aangeklikt: daar zit de meeste ruimte.

De vragen die mensen erachteraan stellen, op volgorde van hoe vaak we ze zien: hoe rijd ik om, tot
wanneer duurt het, geldt het voor auto, fiets of vracht, is het nu of vandaag, wat gaan ze doen,
hoe is het morgen en dit weekend, en waarom is het dicht.

## Wat er veranderd is

| Vraag | Zo staat het er nu |
|---|---|
| Is het nu dicht? | Eén kaart bovenaan: "Dicht ter hoogte van Klazienaveen, in beide richtingen". Een gemeente telt wegen: "14 wegen dicht", met de belangrijkste drie erbij. |
| Tot wanneer? | Staat bij elke plek. Sluit een volgende afsluiting direct aan, dan telt die mee. Gaat maar een deel eerder open, dan staat er "een deel tot …". |
| Vandaag, morgen, dit weekend? | Een blokje van één tot vier regels onder het antwoord. Dagen die hetzelfde zijn, staan samen op één regel. |
| Hoe rijd ik om, welke richting, wat gaan ze doen? | Tik op een regel in de lijst: richting, omleiding, soort werk en wie het meldt klappen open. Je hoeft er niet meer voor naar de kaart. |
| Geldt het voor mij? | De knoppen auto, vracht en fiets veranderen het hele antwoord. |
| Is de brug of tunnel zelf dicht? | De pagina zegt of de brug zelf dicht is, of de weg er vlak bij. |
| Staat de brug open? | "Haringvlietbrug dicht: open voor de scheepvaart", en op de pagina van de weg: "Dicht op de Haringvlietbrug". Tot wanneer weet niemand: dat geeft geen enkele brug door. |

De lijst begint met wat dicht is. Werk waarbij doorrijden mogelijk is, staat onderaan en is ingeklapt
vanaf vier regels. Het blok "Wat er speelt", de vraag-en-antwoordblokken en "Langer afgesloten straten"
zijn weg: alles wat daar stond, staat nu in de lijst zelf. Alleen de vraag wanneer een beweegbare brug
opengaat, is gebleven.

Gemeten op 2 januari 2027, de oude en de nieuwe versie op hetzelfde moment met dezelfde gegevens:

| Lengte op een telefoon | Eerst | Nu |
|---|---|---|
| Gemeente Rotterdam | 36.115 px, 6.232 woorden | 6.181 px, 695 woorden |
| Gemeente Deventer | 11.640 px, 1.935 woorden | 4.724 px, 586 woorden |
| A27 | 9.282 px, 1.458 woorden | 5.061 px, 585 woorden |
| N214 | 3.825 px, 490 woorden | 3.139 px, 303 woorden |

## Afspraken die in de tests vastliggen

- Nergens "open" of "je kunt erdoor" omdat er niets gemeld is. Dan staat er "geen afsluiting gemeld".
- Nergens dat fietsers of vrachtwagens er wel langs mogen omdat ze niet genoemd zijn.
- Tekst van wegbeheerders komt alleen in de pagina als hij langs `web/src/data/safe-text.ts` is gegaan:
  er staan soms namen en telefoonnummers in.
- Een afsluiting staat nooit weggestopt zonder dat het aantal erbij staat.

## Bewust niet gedaan

- Geen aparte pagina's voor "A27 dicht vandaag" of "A27 dicht morgen". Dat zijn dezelfde antwoorden
  op een ander adres, en daar is Google streng op.
- Geen datum van vandaag in de titel in Google: dat verlaagde bij snelwegen juist de doorklik.
- Geen uitlegpagina's over evenementen of fietspaden: daar is nauwelijks vraag naar.

## Meten vanaf 5 januari 2027

1. Doorklik van snelwegen (nu 0,9%), bruggen (2,0%) en tunnels (1,1%).
2. Zoekopdrachten met "tot wanneer", "omleiding", "morgen" en "weekend": plek en klikken.
3. Bezoeken aan de kaart. Die dalen waarschijnlijk, omdat de details nu op de pagina zelf staan.

België en Engeland zijn aparte kopieën van de site en hebben deze wijziging nog niet.
