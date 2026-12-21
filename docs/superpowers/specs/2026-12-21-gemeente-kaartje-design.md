# Kaartje per gemeente om in te sluiten (en korte afsluitingen zichtbaar)

Goedgekeurd door Stan op 21-12-2026 (in het gesprek), met één wijziging: op een telefoon gaat
één tik meteen door, en lang drukken toont het label.

## Waarom

Gemeenten en lokale sites moeten de site met één regel code op hun eigen pagina kunnen zetten.
Dat is de instap van het plan "vertrouwen van buiten" en een bron van bezoekers: elke klik op
een melding opent onze site. Stan zag bovendien dat korte afsluitingen (Kerckelant in
Werkendam, 14 meter) niet op de kaart te zien zijn, en dat het kaartje op een gemeentepagina
niet op de gemeente inzoomt.

## Doelen

1. **Korte afsluitingen zichtbaar (PR 1).** Een lijn die op het scherm te kort is om te zien,
   krijgt een stip op zijn midden. Dat geldt op de grote kaart, op de kaartjes op onze pagina's
   en in het nieuwe kaartje. Bij verder inzoomen, als de lijn zelf goed te zien is, verdwijnt
   de stip.
2. **Gemeentekaartje zoomt op de gemeente (PR 1).** Het kaartje op een gemeente- of
   plaatspagina past zich aan de meldingen in die gemeente aan, in plaats van een vast punt
   met een vast zoomniveau. Een lange melding die ver de gemeente uit loopt (de A27 tot
   Gorinchem) trekt het beeld niet weg.
3. **Kaartje om in te sluiten (PR 2).** `/kaartje/?gemeente=<slug>`: alleen een kaart van de
   gemeente met de meldingen van nu en die binnen 7 dagen beginnen (die lichter). Daaronder één
   regel: aantal, bijgewerkt-tijd en "Bron: Wegwerkzaamheden Nederland" met een link.
   - Muis over een melding: kort label ("Weg dicht · Kerckelant, Werkendam") met
     "Klik voor meer informatie".
   - Klik of tik: opent onze gemeentepagina bij die melding (`#melding=<id>`) in een nieuw
     tabblad. Hun pagina blijft open.
   - Lang drukken op een telefoon: toont het label, zonder door te gaan.
   - Met het toetsenbord bereikbaar; de bronlink is ook een tekstalternatief.
   - Geen advertenties, geen cookiemelding, wel de teller van insluiters.
   - `noindex`: de pagina mag niet in Google komen (dubbele inhoud).
4. **Pagina "Zet dit op je eigen site" (PR 2).** Uitleg, een voorbeeld en de code om te
   kopiëren, per gemeente in te vullen. Die gaat mee in de mails aan gemeenten.

## Niet-doelen

- Geen script-widget op de pagina van de gemeente zelf (MapLibre op hun site, hun CSP):
  alleen een iframe.
- Geen eigen logo of werkgebied op maat; dat is het latere betaalde aanbod.
- Geen advertenties in het kaartje, ook later niet zonder nieuw besluit.

## Wat het níet mag worden

- Een kaartje dat de pagina van de gemeente wegklikt (altijd een nieuw tabblad).
- Een kaartje dat in AdSense of Google als onze pagina meetelt.

## Aanpak (gekozen)

1. **Eigen lichte pagina `/kaartje/` (gekozen).** Gebruikt dezelfde kaartmodule als de
   pagina's, leest de gemeente uit de URL, laadt het bestaande gemeentebestand. Licht, los van
   onze pagina-opmaak, één pagina voor alle gemeenten.
2. Een "kaartjesstand" van de bestaande gemeentepagina (alles behalve de kaart verbergen).
   Afgewezen: laadt de hele pagina en breekt bij elke wijziging van de pagina-opmaak.
3. Een script dat het kaartje in hun eigen pagina bouwt. Afgewezen: MapLibre en onze stijl op
   een gemeentesite, botst met hun CSP en hun opmaak.

Korte afsluitingen: een "stip" (extra punt op het midden van de lijn) in de puntenbron, met
een doorzichtigheid die per zoomniveau afhangt van de lengte van de lijn. Zo telt de stip ook
mee in de clusters van de landelijke kaart.

## Aan de bouwer

- Drempels (hoe kort is "te kort", tot welke lengte een stip): eigen keuze, vastgelegd in
  constanten met uitleg.
- Hoe het kader van de gemeente wordt bepaald: midden van elke melding, niet de hele lijn.
- Teksten van het label: hergebruik de bestaande korte omschrijving van een melding.
