# Herstel na de Google-update van december 2026

Gebouwd op 21 december 2026, op verzoek van Stan ("we doen 1, 2, 3, 4"). Stap 5 (merk en
vertrouwen van buiten: vermeldingen, links, social) pakt Stan zelf op.

---

## Waarom

- De core update van december 2026 (2 tot 18 december) raakte vooral de gemeentepagina's:
  ongeveer 70% minder klikken. "wegwerkzaamheden <stad>" zakte van plek 4,6 naar 9,7.
- Google zette er de AI-samenvatting, de site van de gemeente zelf en Melvin (NDW) boven.
- Melvin wint op naam en vertrouwen, niet op inhoud. De pagina's van Melvin zijn leeg zonder
  script, hebben geen beschrijving en geen sitemap, en Google toont er nog meldingen uit 2022 van.
- Onze pagina's leken te veel op elkaar:
  - 45 tot 83% van de tekst was hetzelfde als op andere pagina's.
  - Dezelfde zin over de belangrijkste afsluiting stond tot zes keer op één pagina.
  - 812 plaatspagina's zeiden alleen "Niets gemeld".
- Google heeft een update voor januari 2027 aangekondigd. Die let op actualiteit en op langere
  vragen.

## Wat er veranderd is

| Stap | Wat | Waar |
|---|---|---|
| 1 | Een plaatspagina (`/plaats/…`) gaat na **14 dagen** zonder meldingen uit Google en uit de sitemap. Dat was 60 dagen. Gemeente-, weg- en brugpagina's houden 60 dagen. Komt er weer iets, dan staat de pagina meteen weer open. Een vragenblok zonder antwoorden staat niet meer in de HTML. | `web/scripts/lib/index-state.mjs`, templates |
| 2 | Nieuw blok **"Wat er speelt"** op gemeente-, plaats- en wegpagina's. Het toont de belangrijkste afsluitingen voor auto's, als gewone tekst in de pagina. Per afsluiting: wat er gebeurt, sinds wanneer en tot wanneer, de verwachte vertraging, de omleiding (met een knop naar Google Maps) en wie het meldt. Een project op meerdere straten staat er één keer. | `web/scripts/lib/melding-facts.mjs` |
| 3 | Minder herhaling. Staat dezelfde afsluiting morgen of dit weekend nog, dan zegt het antwoord "Ja, dezelfde afsluiting als vandaag", met alleen de tijd als die anders is. "Wanneer is de eerstvolgende afsluiting?" noemt nu een nieuwe afsluiting. De vaste zin "Op deze pagina zie je alle wegwerkzaamheden …" is vervangen door de eigen cijfers van de pagina (zie hieronder). | `web/src/ui/road-questions.ts`, `text.mjs` |
| 4 | Een melding met een titel als "Bouwactiviteiten, Eindhoven" of "Wegversmalling, Eindhoven" krijgt de straat ervoor: "Dirk Boutslaan · Bouwactiviteiten, Eindhoven". "Hinder", "Overige" en "Zie tekening" maken plaats voor de straatnaam. | `pipeline/src/title.js` |

De eigen cijfers uit stap 3 zien er zo uit:

> Stand van ma 21 dec 15:55: in de gemeente Zwolle staan 45 meldingen, waarvan 11 met een weg
> dicht, 1 dicht in één richting en 7 met hinder. De afgelopen 7 dagen zijn er 2 begonnen; …

**Privacy.** De vrije tekst van de wegbeheerder bevat soms namen, telefoonnummers en
e-mailadressen. Daarvan komt alleen één korte zin in de pagina, en alleen als die zegt wat er
gebeurt en geen naam, nummer, adres of link bevat. Een omleidingstekst komt er alleen in als die
een weg noemt ("via de Molenweg").

**Naam van een afsluiting.** Het blok noemt een afsluiting naar de straat. Is die niet bekend, dan
gebruikt het het eerste stuk van de titel, maar alleen als daar geen naam, nummer of
contactgegeven in staat. Anders noemt het de weg of de plaats. Zo komt vrije tekst als "Tav
<naam>. Volgend op ons plaatsbezoek …" er niet in. Grote getallen staan er met een punt: 1.487.

## Oude kaartlinks niet meer geblokkeerd (24 december)

Search Console telde op 21 december 5.321 links als `/?id=…` onder "Geïndexeerd, maar geblokkeerd
door robots.txt". Dat zijn oude links naar een melding op de kaart. Google mocht ze niet openen en
zag dus niet dat ze allemaal gewoon de kaart zelf zijn (canonical `/`).

- De regels voor `?id=`, `?c=` en `?b=` zijn uit robots.txt gehaald. Google mag de links nu lezen en
  kan ze samenvoegen met de homepage.
- Er komen vanaf onze eigen pagina's geen nieuwe bij: die linken sinds 9 november met `#`.
- Verwacht: het rapport loopt in de weken na 24 december leeg. De links kunnen eerst nog even
  opduiken als "Alternatieve pagina met correcte canonieke tag". Dat is goed.
- Er is geen bewijs dat deze links de daling van december veroorzaakten.
- België en Engeland houden de regel: daar staan zulke links niet in Google.

## België

Sinds 21 december geldt op wegwerkzaamhedenbelgie.be hetzelfde:

- deelgemeentepagina's (`/plaats/…`) gaan na 14 dagen zonder meldingen uit Google;
- er staat geen lege vragenkop meer in de pagina;
- de vragen zeggen "Ja, dezelfde afsluiting als vandaag";
- het blok "Wat er speelt" staat op de pagina's;
- de intro noemt de eigen cijfers van de pagina.

Het blok herkent ook Vlaamse woorden als "wegenwerken", "nutswerken" en "heraanleg". De
code staat in `belgie/web/`, een kopie van `web/`. Pas een wijziging dus op beide plekken aan.

## Engeland

Sinds 21 december geldt op roadworksengland.co.uk hetzelfde, in het Engels:

- plaatspagina's (`/roadworks/…`) gaan na 14 dagen zonder werken uit Google; area- en
  wegpagina's houden 60 dagen;
- er staat geen lege vragenkop meer in de pagina;
- de vragen zeggen "Yes, the same closure as today", en "When is the next road closure?" noemt
  een nieuwe afsluiting;
- het blok heet daar **"What's happening"**. Een vergunning die over de einddatum heen is, zegt
  "was due to finish on …, no completion notice yet", net als de kaart.

Anders dan in Nederland en België:

- de intro had al eigen cijfers per pagina, dus die is niet veranderd;
- het blok heet in de code `notice-facts` (`england/web/scripts/lib/notice-facts.mjs`), omdat
  er geen Nederlands woord in de Engelse code mag staan.

Proefbouw met de live data van 21 december: 4.655 pagina's, 0 fouten, 3.626 URL's in de sitemap
(live 3.633). De site is pas sinds december live: het oudste "laatst actief" in het geheugen is
19 december. De 14-dagenregel verandert dus pas iets vanaf begin januari.

## Proefbouw Nederland met de echte data van 21 december

| | Getal |
|---|---|
| URL's in de sitemap | van 3.605 (live) naar 3.186 (proefbouw) |
| Plaatspagina's met noindex na de proefbouw | 1.096 van de 2.276 |
| Meldingen met een bekende straat die niet in de titel stond (7 grote gemeenten) | 147 van de 964 |

## Meten

- **Vanaf 5 januari 2027**: kijk in Search Console naar de gemeentepagina's (klikken, positie) en
  naar "wegwerkzaamheden <stad>".
- **Na de januari-update**: vergelijk de 14 dagen na de update met de 14 dagen ervoor.
- Gaat het aantal geïndexeerde pagina's in Search Console omlaag? Dan klopt dat: ongeveer 420
  lege plaatspagina's gaan bewust uit Google.
