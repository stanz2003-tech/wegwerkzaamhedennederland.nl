# Handleiding: Wegwerkzaamheden België eenmalig installeren

## In het kort

- De Belgische site staat in de map `belgie/` van dezelfde repository als de Nederlandse site.
  Hij gebruikt jouw bestaande accounts: GitHub, Cloudflare, AdSense. Er komt niets bij dat geld
  kost, behalve het domein.
- Jij doet zeven dingen, samen ongeveer een uur: het domein bestellen (§1), het domein aan
  Cloudflare hangen (§2), een subdomein voor de data maken (§3), twee instellingen in GitHub
  invullen (§4), de eerste run starten (§5), het domein aan de website koppelen (§6) en de site
  aanmelden bij Google (§7).
- Daarna draait alles vanzelf: de data wordt ongeveer elke tien minuten ververst en de site
  twee keer per dag opnieuw gebouwd.
- AdSense aanvragen doe je pas later, als de site ruim twee maanden oud is en de controlelijst
  groen is (§9). Tot die tijd staan er geen advertenties op de site.

Wat er anders is dan bij de Nederlandse site:

| | Nederland | België |
|---|---|---|
| Map | `web/`, `pipeline/` | `belgie/web/`, `belgie/pipeline/` |
| Workflows | Data, Wekker, Deploy | Data België, Wekker België, Deploy België |
| Bron | NDW | GIPOD, Vlaams Verkeerscentrum, AWV |
| Data-opslag | bucket in Cloudflare R2, map `v1/` | dezelfde bucket, map `be/v1/` |
| Instellingen in GitHub | `DATA_BASE`, `CF_PAGES_PROJECT` | `BE_DATA_BASE`, `BE_CF_PAGES_PROJECT` |

De uitgebreide uitleg per scherm staat in `docs/handleiding.md` (de handleiding van de
Nederlandse site). Hieronder staat per stap welk hoofdstuk daarvan je erbij kunt pakken.

---

## 1. Domein bestellen

Bestel `wegwerkzaamhedenbelgie.be` bij TransIP (zie `docs/handleiding.md` §2). Een .be-domein mag
je ook vanuit Nederland registreren. De beheerder van .be-domeinen (DNS Belgium) kan om een
bevestiging van je gegevens vragen; dat komt per e-mail.

## 2. Het domein aan Cloudflare hangen

Zelfde stappen als `docs/handleiding.md` §3, in je bestaande Cloudflare-account:

1. Cloudflare → **Add a domain** → `wegwerkzaamhedenbelgie.be` → plan **Free**.
2. Cloudflare toont twee nameservers. Vul die in bij TransIP (domein → Nameservers).
3. Wacht tot Cloudflare het domein "Active" noemt (meestal binnen een uur).
4. **SSL/TLS** → **Full (strict)**. **SSL/TLS → Edge Certificates** → **Always Use HTTPS** aan.
5. **Caching → Configuration → Browser Cache TTL** → **Respect Existing Headers**.
6. Doorsturen zonder `www` naar mét `www`: **Rules → Redirect Rules → Create rule** →
   *Hostname equals* `wegwerkzaamhedenbelgie.be` → *Dynamic* →
   `concat("https://www.wegwerkzaamhedenbelgie.be", http.request.uri.path)` → 301 →
   *Preserve query string* aan.

## 3. Een subdomein voor de data

De data van België komt in de bucket die er al is, in een eigen map. Je hoeft dus geen nieuwe
bucket en geen nieuw token te maken. Wel krijgt de bucket een tweede adres.

1. Cloudflare → **R2** → jouw bucket → **Settings** → **Custom Domains** → **Add** →
   `data.wegwerkzaamhedenbelgie.be` → bevestig.
2. Zelfde scherm → **CORS Policy** → **Edit**. Voeg bij `AllowedOrigins` deze twee regels toe
   (laat de Nederlandse staan):

   ```
   "https://www.wegwerkzaamhedenbelgie.be",
   "https://wegwerkzaamhedenbelgie.be"
   ```

3. Cache Rule voor het nieuwe domein, zoals `docs/handleiding.md` §4.7: domein
   `wegwerkzaamhedenbelgie.be` → **Caching → Cache Rules → Create rule** → naam `R2 data cache`
   → *Hostname equals* `data.wegwerkzaamhedenbelgie.be` → **Eligible for cache** → *Edge TTL*:
   **Use cache-control header if present**.

## 4. Twee instellingen in GitHub

GitHub → de repository → **Settings → Secrets and variables → Actions** → tabblad
**Variables** → **New repository variable**, twee keer:

| Naam | Waarde |
|---|---|
| `BE_DATA_BASE` | `https://data.wegwerkzaamhedenbelgie.be/be/v1/` (met de schuine streep aan het eind) |
| `BE_CF_PAGES_PROJECT` | `wegwerk-belgie` |

De geheimen (R2, Cloudflare) zijn dezelfde als van de Nederlandse site; daar hoef je niets aan te
doen. Zolang deze twee variabelen ontbreken, doen de Belgische workflows niets en blijven ze
groen met een melding.

## 5. De eerste run

1. GitHub → **Actions** → **Data België** → **Run workflow**. Na een paar minuten staat de data
   op `https://data.wegwerkzaamhedenbelgie.be/be/v1/meta.json`.
2. **Actions** → **Deploy België** → **Run workflow**. De site staat daarna op
   `https://wegwerk-belgie.pages.dev`.

De eerste dagen zoekt de site bij elke run voor een paar honderd meldingen de straatnaam op.
Meldingen zonder straatnaam staan er wel al op, met de gemeente.

## 6. Het domein aan de website koppelen

Cloudflare → **Workers & Pages** → project `wegwerk-belgie` → **Custom domains** →
**Set up a custom domain** → `www.wegwerkzaamhedenbelgie.be`. Herhaal voor
`wegwerkzaamhedenbelgie.be` zonder `www`. Test daarna `https://www.wegwerkzaamhedenbelgie.be/`.

## 7. Aanmelden bij Google en Bing

1. Search Console → **Property toevoegen** → **Domein** → `wegwerkzaamhedenbelgie.be` →
   Cloudflare herkent de vraag en zet het DNS-record met één klik.
2. **Sitemaps** → `https://www.wegwerkzaamhedenbelgie.be/sitemap.xml` indienen.
3. Bing Webmaster Tools → **Importeren uit Search Console**.

## 8. Kleine dingen die je daarna doet

| Wat | Waar | Waarom |
|---|---|---|
| Bezoekers tellen | Cloudflare → **Analytics & Logs → Web Analytics → Add a site** → `www.wegwerkzaamhedenbelgie.be`; geef mij de code, dan zet ik hem in `belgie/web/site.config.json` | Zonder die code telt de site niets |
| Mailadres | Cloudflare → domein → **Email → Email Routing** → `info@` doorsturen naar je Gmail; test vanaf een ander adres | Het adres staat op /contact/ en is nodig voor AdSense |
| Routeplanner | Geoapify → je sleutel → toegestane websites → `https://www.wegwerkzaamhedenbelgie.be` toevoegen | De sleutel werkt nu alleen op de Nederlandse site |
| Bewaking | healthchecks.io → nieuwe check → de link als geheim `BE_HEALTHCHECK_URL` in GitHub | Mail als de Belgische data stilvalt |

## 9. AdSense (later)

De site komt in je bestaande AdSense-account (**Sites → Site toevoegen**) en wordt apart
beoordeeld. Vraag de beoordeling pas aan als:

- de site ruim twee maanden oud is en de vaste pagina's en gidsen in Google staan;
- de data op de aanvraagdag vers is;
- `ads.txt` op de site staat (dat is al zo, met hetzelfde uitgeversnummer).

De klik op "Beoordeling aanvragen" en het aanmaken van advertentieblokken doe jij, of ik met
jouw uitdrukkelijke ja. De zoekvraag in Vlaanderen piekt in maart–april en augustus–oktober;
aanvragen rond maart past daar goed bij.

## 10. Als er iets niet werkt

| Wat je ziet | Oorzaak | Wat te doen |
|---|---|---|
| Deploy België is groen maar er is geen site | De twee variabelen uit §4 ontbreken | Vul ze in en start Deploy België opnieuw |
| Site laadt, kaart blijft leeg, de browser noemt "CORS" | De CORS-regel uit §3 mist het Belgische adres | §3 stap 2 |
| Site laadt, kaart blijft leeg, geen CORS-fout | `BE_DATA_BASE` klopt niet (schuine streep vergeten, `be/v1/` vergeten) | §4, daarna Deploy België opnieuw |
| "Gegevens niet actueel" op de site | Data België is gestopt of faalt | Actions → Data België: is de laatste run rood, lees dan de stap die faalde; is er geen run, start hem met **Run workflow** |
| Kaart en lijst actueel, maar gemeente- en wegpagina's tonen oude meldingen | De bestanden in `gemeenten/` en `roads/` worden niet meer geüpload. Ze gaan alleen mee in een run die GIPOD opnieuw downloadde (om de 30 minuten). Tot 21 december 2026 sloeg een fout in `data-belgie.yml` ze bij elke run over: ze stonden vast op 19 december | Kijk in de laatste run bij "Upload changed files to R2" of er `gemeenten/`-regels staan. `infra/test/workflows.test.mjs` bewaakt de regel |

De waakhond die de Nederlandse keten herstart, kijkt nog niet naar België. Valt de Belgische keten
stil, dan start het schema in Data België hem binnen een half uur opnieuw.
