# Groei-onderzoek december 2026: een pagina per afgesloten straat

Onderzoek en bouw van 4 december 2026, op verzoek van Stan ("zorg dat de site de volgende stap zet
en doorgroeit"). Wat hier gemeten is, staat er als meting; wat een schatting is, staat er als
schatting.

---

## 0. In het kort

Mensen zoeken op de **naam van hun straat** ("Nedereindseweg afgesloten"). Die zoekopdrachten
komen nu uit op de gemeentepagina, gemiddeld op plek 5,3. Daar staat de straat ergens in een lange
lijst, en de titel in Google noemt de straat niet.

Daarom krijgt elke straat die **twee weken of langer dicht is voor auto's** nu een eigen pagina:
`/straat/nedereindseweg-utrecht/`. De pagina zegt bovenaan of je er nu langs kunt, tot wanneer de
straat dicht is, wie het gemeld heeft en, als de wegbeheerder die noemt, hoe je omrijdt. Is de
afsluiting voorbij, dan verdwijnt de pagina weer.

| | Getal (proefbouw met de echte data van 4 december) |
|---|---|
| Straatpagina's | **1.466** |
| Gemeenten met minstens één straatpagina | 283 |
| Meeste straten | Rotterdam 67, Utrecht 35 |
| Pagina's in de sitemap | van ± 2.722 naar 4.188 |
| Straatpagina's met één melding | 1.136 |
| Straatpagina's met een omleidingsroute in de titel | 35 |

**Wat dit moet opleveren (schatting).** De straatzoekopdrachten die nu al op gemeentepagina's
binnenkomen, zijn goed voor 966 klikken per 28 dagen. Staat een straatpagina op plek 1 tot 3 in
plaats van 5,3, dan is twee tot drie keer zoveel klikken op die zoekopdrachten redelijk, plus
zoekopdrachten waar de site nu helemaal niet op verschijnt. Reken op enkele tientallen tot ruim
honderd extra bezoeken per dag na een maand, niet op een verdubbeling van de site. Het echte getal
meten we (§5).

---

## 1. Wat er gemeten is

Search Console, 28 dagen tot en met 3 december 2026:

| | Klikken | Vertoningen | Gem. plek |
|---|---|---|---|
| Hele site | 37.700 | 493.000 | |
| Gemeentepagina's | 23.984 | | 4,5 |
| Plaatspagina's | 9.288 | | 5,5 |
| Zoekopdrachten met een straatnaam die op een gemeentepagina uitkomen | 966 (319 verschillende zoekopdrachten) | 8.685 | 5,3 |

Gemeente- en plaatspagina's zijn samen 88% van de klikken (zie ook de meting van 21 november). De
vraag zit dus lokaal, en binnen lokaal is de straat het kleinste stukje waar mensen nog op zoeken.

**Waarom dit geen "pagina per melding" is.** Het onderzoek van november raadde een pagina per
melding af. Dat blijft zo: een melding van één nacht is weg voordat Google de pagina kent, en de
meeste meldingen hebben geen naam waar iemand op zoekt. Een straatpagina bestaat alleen als er een
naam is waar mensen op zoeken én de afsluiting lang genoeg duurt om gevonden te worden. Eerlijk is
wel: 1.136 van de 1.466 pagina's gaan op dit moment over precies één melding. Het verschil met de
gemeentepagina is dan het antwoord bovenaan, de titel en de omleiding, niet de hoeveelheid tekst.
Dat is het risico van deze stap (§4).

---

## 2. De regel: welke straat krijgt een pagina

Een straat krijgt een pagina als er minstens één melding is die aan alles voldoet:

1. Het is **werk of een afsluiting**. Een evenement telt niet mee: de weekmarkt ("Markt
   Florijnburg iedere dinsdag") zou anders een pagina "afgesloten?" krijgen.
2. De straat is **dicht voor auto's** (niet alleen het fietspad of een rijstrook).
3. De afsluiting duurt van begin tot eind **14 dagen of langer**, of heeft geen einddatum, en is
   nog niet voorbij.
4. De straat is **de hele periode dicht**, niet alleen in blokken. Werk van drie weken waarbij
   de straat alleen 's nachts dicht is, telt niet mee (103 straten op 4 december): overdag rijd je
   er gewoon door, en dan klopt "twee weken dicht" niet.
5. De melding **noemt de straat zelf** in haar titel of omschrijving. De straatnaam komt van de
   adreszoeker van PDOK (de weg het dichtst bij het midden van de melding); bij een kruising kan
   dat de zijstraat zijn. Alleen als de wegbeheerder dezelfde naam gebruikt, vertrouwen we hem.
6. De weg heeft **geen wegnummer**. De A2 en de N201 hebben hun eigen wegpagina.

Staat de pagina er eenmaal, dan toont ze alle meldingen op die straat in die woonplaats, ook de
kortere.

Het adres is `/straat/<straat>-<woonplaats>/`, zodat de Dorpsstraat in twee dorpen twee pagina's
geeft. Bij 7 dagen als grens waren het 1.747 pagina's; bij 14 dagen 1.569, en zonder de straten die
alleen in blokken dicht zijn (regel 4) 1.466. Gekozen is 14 dagen, omdat een nieuwe pagina dagen
nodig heeft om in Google te komen.

**Wat er bewust niet op staat.** De vrije tekst van de wegbeheerder staat niet in de vaste tekst
van de pagina: daar staan soms namen en telefoonnummers van contactpersonen in. Wel: de periode, het
soort melding, wie het gemeld heeft en de omleiding.

**Twee randgevallen, gemeten op 4 december.** Een melding over de "Oude Dorpsstraat" die door de
adreszoeker op de "Dorpsstraat" wordt gelegd, zou op de verkeerde pagina komen: dat kwam 0 keer
voor. Een afsluiting die pas over meer dan 30 dagen begint, zou een pagina geven waar nog niets op
staat: ook 0 keer. Voor beide is daarom niets gebouwd.

**Omleiding.** Van de 5.423 omleidingsregels in de data zeggen er 620 echt hoe je rijdt ("omgeleid
via de Bergwal"). 2.708 zijn alleen de naam van een bordenroute ("Omleiding 3"). Alleen de regels
met een route komen op de pagina, en alleen dan belooft de titel een omleiding. Een weg zonder naam
("nn") laten we uit de zin weg, en een regel met een telefoonnummer of e-mailadres laten we
helemaal weg.

---

## 3. Wat er gebouwd is

- **De pijplijn** geeft bij elke melding zonder wegnummer de straatnaam mee (`ItemDetail.street`).
- **De bouw** maakt de straatpagina's uit de gemeentebestanden van dat moment. Zonder actuele data
  komen er geen straatpagina's; de bouw mislukt daar niet door.
- **De straatpagina** werkt als een plaatspagina: antwoordkaart, de dagen vooruit, kaart, lijst,
  vragenblok ("Is de Nedereindseweg in Utrecht vandaag dicht?"), de feiten van de afsluiting en
  links naar de andere afgesloten straten in dezelfde plaats.
- **Gemeente- en plaatspagina's** hebben een blok "Langer afgesloten straten in …" met een link
  per straat (hooguit 100 bij naam). Zo vindt Google de nieuwe pagina's en vindt een bezoeker zijn
  straat zonder de hele lijst door te lezen.
- **De 404-pagina** legt uit dat een straatpagina verdwijnt als de afsluiting voorbij is.

Waar het in de code staat: de regels in `web/src/data/street.ts`, de pagina's in
`web/scripts/lib/street-pages.mjs`, het sjabloon in `web/templates/street.html`, de tests in
`web/test/street-pages.test.mjs`.

**Twee knoppen om aan te draaien:**

| Knop | Waar | Nu |
|---|---|---|
| Vanaf hoeveel dagen een straat een pagina krijgt | `STREET_MIN_CLOSURE_DAYS` in `web/src/data/street.ts` | 14 |
| Hoeveel straten een gemeentepagina bij naam noemt | `MAX_STREET_LINKS` in `web/scripts/lib/street-pages.mjs` | 100 |

---

## 4. Waar je op moet letten

1. **Veel nieuwe pagina's in één keer.** De sitemap groeit met ruim de helft. Google nam eerder
   niet alles op (27 november: 1.648 van de 2.634 pagina's in de index, plaatspagina's liepen
   achter). Het kan dus weken duren voor de straatpagina's meetellen, en een deel komt er
   misschien nooit in.
2. **AdSense.** Op 25 oktober was de afwijzing "content van weinig waarde". De straatpagina's
   hebben een eigen antwoord en eigen feiten, maar lijken op elkaar. Komt er een waarschuwing van
   AdSense, of zakt het aantal geïndexeerde gemeentepagina's, zet de grens dan op 30 dagen of haal
   de advertenties van de straatpagina's.
3. **Pagina's die verdwijnen.** Een afsluiting die afloopt, geeft daarna een 404. Dat is zo
   bedoeld (er valt niets meer te melden), maar Search Console zal ze tonen onder "Niet gevonden".
   Dat is geen fout.
4. **Het blok op de gemeentepagina staat laag**, onder het vragenblok. Blijkt uit de meting dat
   bijna niemand erop klikt, dan kan het hoger.

---

## 5. Meten

Rond **1 januari 2027** (drie tot vier weken na de eerste straatpagina's), in Search Console:

1. Filter op pagina **bevat `/straat/`**: klikken, vertoningen en gemiddelde plek.
2. Pagina's → indexering: hoeveel van de `/straat/`-adressen zijn opgenomen.
3. Vergelijk de gemeentepagina's met de 28 dagen ervoor: zijn zij klikken kwijtgeraakt aan de
   straatpagina's, of is het erbij gekomen? (Uitgangspunt: 23.984 klikken, plek 4,5.)
4. AdSense: opbrengst per 1.000 weergaven op `/straat/` naast die van `/gemeente/`.

**Geslaagd** als de straatpagina's samen meer dan 1.500 klikken per 28 dagen halen zonder dat de
gemeentepagina's evenveel inleveren. **Terugdraaien of aanscherpen** als er na vier weken minder
dan 300 pagina's in de index staan of AdSense een waarschuwing stuurt.

---

## 6. Wat er nog open staat uit eerder onderzoek

- Het anker op de kaart en de doorklik naar de pagina's (PR #35): meten rond 9 december.
- De titels van de snelwegpagina's: klikpercentage meten rond 21 december.
- De antwoordkaart, variant A, B of C: nog niet gekozen.
