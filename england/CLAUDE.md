# Roadworks England: werkinstructies voor Claude

Dit is de Engelse zus van wegwerkzaamhedennederland.nl, in de map `england/` van dezelfde
repository. De regels uit de `CLAUDE.md` in de hoofdmap gelden ook hier (Nederlands met Stan,
eerst een test, branch + PR, mergen alleen als alles groen is). Hieronder wat voor Engeland anders is.

## Waar alles draait

| Onderdeel | Waar | Bestand |
|---|---|---|
| Data ophalen en publiceren, elke ~20 min | GitHub Actions, **Data England** | `.github/workflows/data-england.yml`, `england/pipeline/` |
| Cadans: wacht 15 min, controleert, start de volgende run | GitHub Actions, **Wekker England** (environment `wekker-england`) | `.github/workflows/wekker-england.yml`, `england/infra/wekker/` |
| Geheugen van de pipeline (open vergunningen, cursor) | privé R2-bucket, `_state/` | `england/infra/state-r2.mjs` |
| Vergunningen van Street Manager ontvangen | Cloudflare Worker `roadworks-england-receiver` + D1 | `england/infra/receiver/` |
| Maandarchief afspelen (eerste vulling, reparatie) | GitHub Actions, **Archive England** (2e, 9e, 23e) | `.github/workflows/archive-england.yml` |
| Website (statisch, 4× per dag) | Cloudflare Pages, **Deploy England** | `.github/workflows/deploy-england.yml`, `england/web/` |
| IndexNow (Bing) | GitHub Actions, **IndexNow England** | `england/infra/indexnow.mjs` |

Achtergrond: `england/docs/spec.md` (techniek), `england/docs/handleiding.md` (installatie en
§15 problemen oplossen), `england/docs/web-port.md` en `england/docs/style-guide.md` (de site).

## Werkwijze

- `england/` staat op zichzelf: eigen `package.json` en lockfile. Installeren en testen vanuit
  `england/`: `npm ci`, dan `npm test`. Losse delen: `node --test "infra/test/*.test.mjs"`,
  `node --test "infra/receiver/test/*.test.mjs"`, en in `england/web`
  `node --test "test/*.test.mjs"` en `../node_modules/.bin/tsc --noEmit -p .`. Altijd een glob
  tussen aanhalingstekens.
- Alles wat een bezoeker leest is Brits Engels (`docs/style-guide.md`); `test/no-dutch.test.mjs`
  bewaakt dat. Contractcodes (`werk`, `afsluiting`, `dicht`, `hinder`) blijven Nederlands.
- Raak de Nederlandse site (`web/`, `pipeline/`, `infra/`, hun workflows) en `*-belgie.yml` niet
  aan vanuit een Engelse wijziging, en niet de `package.json` of `.gitignore` in de hoofdmap.
- Na een wijziging in hoe de pipeline vergunningen of afsluitingen leest: draai de waarheidschecks,
  die met eigen regels naast de ruwe bron leggen wat er gepubliceerd is.
  `node pipeline/bin/check-sm.js --state <permits.ndjson.gz> --out <map met data>` (Street
  Manager; op 1 dec 2026 klopten alle 28.021) en `node pipeline/bin/check-nh.js` (National
  Highways, leest de feed van vandaag).
- **Open punt, eind maart 2027**: de tijden van National Highways en TfL zijn alleen in de winter
  gecontroleerd (Londen = UTC). Controleer in de eerste week na 28 maart 2027 of ze in de zomertijd
  nog kloppen (`spec.md` §2, "Summer time").
- R2-schrijfacties zijn krap: Nederland, Engeland en België delen 1 miljoen per maand. Een
  wijziging die meer bestanden per run laat uploaden, rekent eerst na in `spec.md` §6.
- De ontvanger staat pas live na `npx wrangler@4 deploy` in `england/infra/receiver` op Stans
  laptop (Cloudflare-login). Een merge rolt hem niet uit. Zeg dat er altijd bij.

## Storing: "de Engelse data is niet actueel"

1. **Hoe oud is de data?** `https://data.<domein>/v1/meta.json` (het domein staat in
   `england/web/site.config.json`): `generated` moet jonger zijn dan 50 minuten. Kijk ook naar
   `sources.streetManager`: `ok`, `gap`, `error`.
2. **Wat doen de workflows?** Dezelfde openbare GitHub-API als in de hoofd-`CLAUDE.md`, met
   `data-england.yml` en `wekker-england.yml`.
3. **Herken het patroon:**

| Wat je ziet | Oorzaak | Wat te doen |
|---|---|---|
| Data England groen met "not configured yet" | secrets of variabelen ontbreken | `handleiding.md` §7 |
| Data England rood, exit 2 "Validation floor not met" | het geheugen is leeg of kwijt | Stan: **Archive England** met de laatste drie maanden, daarna **Data England** |
| Data England rood, exit 2 "items fell from … to …" | aantal werken in 20 min >40% gezakt: beschadigd of oud geheugen | Archive England; klopt de daling echt, dan Run workflow met *accept_drop* |
| `streetManager.ok: false`, `failingSince` gezet; na 2 uur rood bij "Are the sources healthy?" | ontvanger onbereikbaar of token klopt niet | ontvanger-URL openen; `EXPORT_TOKEN` (Worker) = `EN_RECEIVER_TOKEN` (GitHub) |
| `streetManager.messages: 0` terwijl DfT het endpoint heeft aangemeld | het SNS-abonnement is niet bevestigd | lees het logboek `sns_journal` in D1 (`handleiding.md` §5.4a); `wrangler tail roadworks-england-receiver` toont live of er iets binnenkomt |
| `streetManager.gap: true` | keten lag langer dan zeven dagen stil | Archive England speelt de maand af; tot dan missen er berichten |
| Wekker-runs maar geen Data-runs, of geen van beide | zelfde patronen als bij Nederland (spookrun, verloren dispatch) | zie de hoofd-`CLAUDE.md`; het schema (:17 en :47) start de keten ook opnieuw |

Een cloudsessie kan geen workflow starten: vraag Stan om **Actions → Data England → Run
workflow** in de GitHub-app.
