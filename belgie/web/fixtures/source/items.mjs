/**
 * The fixture item set for Flanders: 41 items that are active now, 20 planned within 25 days and
 * 7 live records (3 jams, 4 incidents). All times are offsets in milliseconds from the base
 * timestamp (`s` start, `e` end or null = open ended, `d.upd` last change), so the same table
 * works for any `--now`.
 *
 * Ids follow the three sources of belgie/README.md: `GIPOD_<n>` (municipal streets and events),
 * `VC_<n>` (Vlaams Verkeerscentrum: jams, incidents and what is closed on motorways right now)
 * and `AWV_<werf>_<n>` (Agentschap Wegen en Verkeer: works on gewestwegen and motorways).
 * GIPOD items carry `d.gevolg`, the consequence as GIPOD words it; their verdict follows from
 * that text (helpers.mjs `gevolgVerdict`). There is no open feed for bridge openings.
 *
 * Coordinates are real-ish WGS84 positions inside the Flanders bbox [2.5, 50.67, 5.92, 51.51].
 */
import { DAY, HOUR, MIN, gevolgVerdict, iso, line, multiline, nightlyPeriods, point } from './helpers.mjs';

/** Municipal works: [woonplaats (deelgemeente), gemeente, provCode, lon, lat, street, owner]. */
const PLACES = [
  ['Antwerpen', 'Antwerpen', 'BE-VAN', 4.40012, 51.21214, 'Nationalestraat', 'Stad Antwerpen'],
  ['Berchem', 'Antwerpen', 'BE-VAN', 4.43214, 51.19412, 'Grotesteenweg', 'Stad Antwerpen'],
  ['Gent', 'Gent', 'BE-VOV', 3.71614, 51.04212, 'Kortrijksesteenweg', 'Stad Gent'],
  ['Ledeberg', 'Gent', 'BE-VOV', 3.74312, 51.03714, 'Hundelgemsesteenweg', 'Stad Gent'],
  ['Leuven', 'Leuven', 'BE-VBR', 4.70814, 50.87712, 'Tiensestraat', 'Stad Leuven'],
  ['Heverlee', 'Leuven', 'BE-VBR', 4.69612, 50.86314, 'Naamsesteenweg', 'Stad Leuven'],
  ['Mechelen', 'Mechelen', 'BE-VAN', 4.47612, 51.02414, 'Hoogstraat', 'Stad Mechelen'],
  ['Walem', 'Mechelen', 'BE-VAN', 4.45814, 51.06712, 'Koning Albertstraat', 'Stad Mechelen'],
  ['Hasselt', 'Hasselt', 'BE-VLI', 5.33412, 50.93814, 'Kempische Steenweg', 'Stad Hasselt'],
  ['Kermt', 'Hasselt', 'BE-VLI', 5.25714, 50.94612, 'Diestersteenweg', 'Stad Hasselt'],
  ['Sint-Kruis', 'Brugge', 'BE-VWV', 3.25214, 51.21512, 'Moerkerkse Steenweg', 'Stad Brugge'],
  ['Kortrijk', 'Kortrijk', 'BE-VWV', 3.26814, 50.82012, 'Doorniksewijk', 'Stad Kortrijk'],
  ['Aalst', 'Aalst', 'BE-VOV', 4.02814, 50.94012, 'Gentsesteenweg', 'Stad Aalst'],
  ['Maasmechelen', 'Maasmechelen', 'BE-VLI', 5.69314, 50.96512, 'Koninginnelaan', 'Gemeente Maasmechelen'],
  ['Oostende', 'Oostende', 'BE-VWV', 2.92114, 51.22412, 'Torhoutsesteenweg', 'Stad Oostende'],
  ['Genk', 'Genk', 'BE-VLI', 5.50212, 50.96412, 'Europalaan', 'Stad Genk'],
  ['Geel', 'Geel', 'BE-VAN', 4.98714, 51.16312, 'Antwerpseweg', 'Stad Geel'],
  ['Sint-Niklaas', 'Sint-Niklaas', 'BE-VOV', 4.14412, 51.16214, 'Parklaan', 'Stad Sint-Niklaas'],
  ['Lommel', 'Lommel', 'BE-VLI', 5.31314, 51.22812, 'Stationsstraat', 'Stad Lommel'],
  ['Halle', 'Halle', 'BE-VBR', 4.24014, 50.73112, 'Nijvelsesteenweg', 'Stad Halle'],
  ['Bonheiden', 'Bonheiden', 'BE-VAN', 4.54514, 51.02312, 'Mechelsesteenweg', 'Gemeente Bonheiden'],
  ['Alsemberg', 'Beersel', 'BE-VBR', 4.33612, 50.74212, 'Brusselsesteenweg', 'Gemeente Beersel'],
];

const WORK_SUBS = ['maintenanceWork', 'resurfacingWork', 'installationWork', 'roadMarkingWork', 'treeAndVegetationCuttingWork'];
const WORK_LABELS = {
  maintenanceWork: 'Onderhoud aan de rijbaan',
  resurfacingWork: 'Nieuw asfalt',
  installationWork: 'Kabels en leidingen leggen',
  roadMarkingWork: 'Nieuwe wegmarkering',
  treeAndVegetationCuttingWork: 'Bomen kappen langs de weg',
};
/** Sewer and cable works are reported by the utility itself, not by the municipality. */
const UTILITIES = ['Fluvius', 'Aquafin'];

const LOCAL_ONLY = 'Geen doorgang voor gemotoriseerd verkeer, uitgezonderd plaatselijk verkeer';
const FEWER_LANES = 'Beperkte doorgang: vermindering van rijstroken';
/** What an ordinary municipal work does to traffic, in GIPOD's words. */
const HINDER_GEVOLGEN = ['Beperkte doorgang: versmalde rijstroken', 'Wisselend verkeer', 'Snelheidsbeperking'];

/**
 * The active municipal items that are more than hindrance, by PLACES index. `days` stretches the
 * hindrance: a street that is closed for cars for two weeks or longer gets a page of its own
 * (src/data/street.ts), so Ledeberg, Heverlee, Lommel and Bonheiden do and Walem does not.
 */
const SPECIAL = {
  3: { gevolg: LOCAL_ONLY, days: 18 },
  5: { gevolg: 'Afgesloten in 1 rijrichting', days: 30 },
  7: { gevolg: 'Geen doorgang voor gemotoriseerd verkeer, uitgezonderd hulpdiensten' },
  17: { gevolg: 'Hoogtebeperking' },
  18: { gevolg: `${LOCAL_ONLY}; Geen doorgang voor fietsers`, days: 21 },
  20: { gevolg: LOCAL_ONLY, days: 45 },
};

/** Motorway and gewestweg items, plus the hand-written GIPOD ones (the interesting geometry and impact cases). */
export function highwayItems() {
  return [
    {
      id: 'VC_2100001', cat: 'werk', sub: 'resurfacingWork', sev: 3, title: 'E40 · Erpe-Mere → Aalst',
      road: 'E40', roadType: 'E', gemeente: 'Erpe-Mere', prov: 'BE-VOV', src: 'Vlaams Verkeerscentrum',
      s: -4 * HOUR, e: 9 * HOUR, prob: 'certain',
      g: line([[3.90214, 50.96612], [3.95018, 50.94514], [3.99212, 50.92918], [4.03014, 50.91512]]),
      d: {
        desc: 'De rechterrijstrook is afgesloten voor asfaltwerk. Houd rekening met extra reistijd.',
        detour: 'Volg de omleidingsborden via de N9.',
        lanes: { closed: 1, open: 2, total: 3 }, speed: 70, delay: 'upToTenMinutes', delaySec: 480,
        from: 'Erpe-Mere', to: 'Aalst', dir: 'positive', status: 'running', works: 'resurfacingWork',
        // Double publication: the AWV planning record was folded into this actual measure. Its id
        // is deliberately not an item of its own: the pipeline drops the duplicate.
        related: ['AWV_47120_1'], upd: -35 * MIN,
      },
    },
    {
      id: 'VC_2100002', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 4, title: 'E40 · rijbaan dicht bij Ternat',
      road: 'E40', roadType: 'E', gemeente: 'Ternat', woonplaats: 'Ternat', prov: 'BE-VBR',
      src: 'Vlaams Verkeerscentrum', s: -90 * MIN, e: 14 * HOUR, closed: true, prob: 'certain',
      g: multiline([
        [[4.10512, 50.89318], [4.17014, 50.87512], [4.23518, 50.86914]],
        [[4.23518, 50.86814], [4.17014, 50.87412], [4.10512, 50.89218]],
      ]),
      d: {
        desc: 'Beide rijbanen zijn dicht tussen Affligem en Groot-Bijgaarden. Het verkeer wordt omgeleid.',
        detour: 'Omleiding via de N9 en de R0.', lanes: { closed: 3, total: 3 },
        // Signed detour route (`detourGeom`): a simplified polyline of at most 12 points.
        detourGeom: [[4.10512, 50.89318], [4.13014, 50.90812], [4.19812, 50.91014], [4.25018, 50.90512], [4.28514, 50.89614], [4.27012, 50.87812], [4.23518, 50.86914]],
        delay: 'betweenThirtyMinutesAndOneHour', delaySec: 2400, from: 'Affligem', to: 'Groot-Bijgaarden', dir: 'both',
        status: 'running', works: 'maintenanceWork', upd: -20 * MIN,
      },
    },
    {
      id: 'VC_2100003', cat: 'werk', sub: 'laneClosures', sev: 2, title: 'E19 · Kontich → Mechelen-Noord',
      road: 'E19', roadType: 'E', gemeente: 'Kontich', woonplaats: 'Kontich', prov: 'BE-VAN',
      src: 'Vlaams Verkeerscentrum', s: -6 * DAY, e: 12 * DAY, prob: 'certain',
      g: line([[4.44812, 51.14914], [4.44218, 51.12212], [4.43814, 51.09818], [4.45212, 51.07214]]),
      d: {
        desc: 'Er is één rijstrook minder beschikbaar tot de werken aan de brug klaar zijn.',
        lanes: { closed: 1, open: 3, total: 4 }, speed: 90, delay: 'upToTenMinutes',
        from: 'Kontich', to: 'Mechelen-Noord', dir: 'positive', status: 'running', works: 'constructionWork', upd: -3 * DAY,
      },
    },
    {
      id: 'VC_2100004', cat: 'werk', sub: 'narrowLanes', sev: 2, title: 'E19 · versmalde rijstroken bij Zemst',
      road: 'E19', roadType: 'E', gemeente: 'Zemst', woonplaats: 'Zemst', prov: 'BE-VBR',
      src: 'Vlaams Verkeerscentrum', s: -2 * DAY, e: 20 * DAY, prob: 'certain', veh: ['lorry'],
      g: multiline([
        [[4.46412, 51.00814], [4.45618, 50.98412], [4.44712, 50.96014]],
        [[4.44812, 50.96014], [4.45718, 50.98412], [4.46512, 51.00814]],
      ]),
      d: {
        desc: 'De rijstroken zijn versmald in beide richtingen. Vrachtverkeer mag er niet inhalen.',
        speed: 90, dir: 'both', vehicles: ['lorry'], status: 'running', works: 'maintenanceWork', upd: -26 * HOUR,
      },
    },
    {
      id: 'VC_2100005', cat: 'werk', sub: 'laneClosures', sev: 3, title: 'E313 · Hasselt-West → Hasselt-Zuid',
      road: 'E313', roadType: 'E', gemeente: 'Hasselt', woonplaats: 'Hasselt', prov: 'BE-VLI',
      src: 'Vlaams Verkeerscentrum', s: -50 * MIN, e: 6 * HOUR, prob: 'certain',
      g: line([[5.27014, 50.92312], [5.30818, 50.90614], [5.34512, 50.89518]]),
      d: {
        desc: 'Werk aan de geluidsschermen: de linkerrijstrook is dicht.', lanes: { closed: 1, open: 2, total: 3 },
        speed: 70, delay: 'betweenTenMinutesAndThirtyMinutes', delaySec: 900, from: 'Hasselt-West', to: 'Hasselt-Zuid',
        dir: 'positive', status: 'running', works: 'maintenanceWork', upd: -12 * MIN,
      },
    },
    {
      id: 'VC_2100006', cat: 'werk', sub: 'speedRestrictionInOperation', sev: 1, title: 'E313 · snelheidsbeperking bij Geel',
      road: 'E313', roadType: 'E', gemeente: 'Geel', woonplaats: 'Geel', prov: 'BE-VAN',
      src: 'Vlaams Verkeerscentrum', s: -11 * HOUR, e: 4 * DAY, prob: 'certain',
      g: line([[4.93012, 51.11818], [4.98014, 51.10912], [5.03018, 51.10114]]),
      d: { desc: 'Tijdelijk 70 km/u vanwege werk aan de pechstrook.', speed: 70, dir: 'both', status: 'running', works: 'roadsideWork', upd: -5 * HOUR },
    },
    {
      id: 'AWV_2100007_1', cat: 'werk', sub: 'maintenanceWork', sev: 2, title: 'A12 · Aartselaar → Boom',
      road: 'A12', roadType: 'A', gemeente: 'Boom', prov: 'BE-VAN', src: 'Agentschap Wegen en Verkeer',
      s: -20 * DAY, e: 60 * DAY, prob: 'certain',
      g: line([[4.37914, 51.12512], [4.37418, 51.10814], [4.36912, 51.09318], [4.36414, 51.07612]]),
      d: {
        desc: 'Langdurige werken aan de A12. Eén rijstrook per richting beschikbaar.',
        lanes: { closed: 1, open: 1, total: 2 }, speed: 70, from: 'Aartselaar', to: 'Boom', dir: 'both',
        status: 'running', works: 'constructionWork',
        // Two records merged into this one (the plural wording in the detail view): a second
        // inname of the same werf and the GIPOD hindrance that AWV refers to.
        related: ['AWV_2100007_2', 'GIPOD_18411327'], upd: -2 * DAY,
      },
    },
    {
      id: 'VC_2100008', cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: 'A12 · afrit dicht bij Ekeren',
      road: 'A12', roadType: 'A', gemeente: 'Antwerpen', woonplaats: 'Ekeren', prov: 'BE-VAN',
      src: 'Vlaams Verkeerscentrum', s: -30 * MIN, e: 11 * HOUR, closed: true, prob: 'certain',
      g: line([[4.39312, 51.27614], [4.39918, 51.28812], [4.40414, 51.29918]]),
      d: {
        desc: 'De afrit Ekeren is afgesloten. Volg de omleiding.', detour: 'Volg de omleiding via afrit Leugenberg.',
        lanes: { closed: 2, total: 2 }, dir: 'negative', status: 'running', works: 'maintenanceWork', upd: -30 * MIN,
      },
    },
    {
      id: 'AWV_2100009_1', cat: 'werk', sub: 'laneClosures', sev: 2, title: 'N8 · Bissegem',
      road: 'N8', roadType: 'N', gemeente: 'Kortrijk', woonplaats: 'Bissegem', prov: 'BE-VWV',
      src: 'Agentschap Wegen en Verkeer', s: -3 * HOUR, e: 3 * DAY, prob: 'probable',
      g: line([[3.23814, 50.82612], [3.21218, 50.82314]]),
      d: { desc: 'Groot onderhoud aan het wegdek van de N8.', lanes: { closed: 1, open: 1, total: 2 }, speed: 50, dir: 'both', status: 'running', works: 'resurfacingWork', upd: -8 * HOUR },
    },
    {
      id: 'AWV_2100010_2', cat: 'werk', sub: 'laneClosures', sev: 2, title: 'R8 · Kortrijk-Zuid',
      road: 'R8', roadType: 'R', gemeente: 'Kortrijk', woonplaats: 'Kortrijk', prov: 'BE-VWV',
      src: 'Agentschap Wegen en Verkeer', s: -7 * HOUR, e: 26 * DAY, prob: 'probable',
      g: line([[3.25214, 50.80512], [3.26418, 50.80114], [3.27812, 50.79918]]),
      d: { desc: 'De brug over de E17 wordt vernieuwd. Er is één rijstrook beschikbaar.', lanes: { closed: 1, open: 1, total: 2 }, speed: 50, dir: 'both', status: 'running', works: 'constructionWork', upd: -4 * DAY },
    },
    {
      id: 'GIPOD_2100011', cat: 'evenement', sub: 'bicycleRace', sev: 3, title: 'Wielerwedstrijd in Lommel',
      road: 'N71', roadType: 'N', gemeente: 'Lommel', woonplaats: 'Lommel', prov: 'BE-VLI',
      src: 'Stad Lommel', s: -2 * HOUR, e: 5 * HOUR, closed: true, prob: 'certain',
      g: line([[5.27014, 51.20812], [5.31018, 51.20914], [5.35012, 51.21118]]),
      d: {
        desc: 'Wielerwedstrijd over de N71. De weg is dicht voor doorgaand verkeer.', detour: 'Volg de borden rond het centrum.',
        gevolg: 'Geen doorgang voor gemotoriseerd verkeer, uitgezonderd hulpdiensten', dir: 'both', status: 'running', works: 'bicycleRace', upd: -3 * DAY,
      },
    },
    {
      id: 'VC_2100012', cat: 'overig', sub: 'hardShoulderRunningInOperation', sev: 0, title: 'R1 · spitsstrook open bij Berchem',
      road: 'R1', roadType: 'R', gemeente: 'Antwerpen', woonplaats: 'Berchem', prov: 'BE-VAN',
      src: 'Vlaams Verkeerscentrum', s: -40 * MIN, e: 2 * HOUR, prob: 'certain',
      g: line([[4.41814, 51.19312], [4.43518, 51.19614], [4.45012, 51.20318]]),
      d: { desc: 'De spitsstrook is open om het verkeer beter door te laten stromen.', dir: 'positive', status: 'running', upd: -40 * MIN },
    },
    {
      id: 'GIPOD_2100013', cat: 'werk', sub: 'installationWork', sev: 1, title: 'Warmtenet Kessel-Lo',
      roadType: 'lokaal', gemeente: 'Leuven', woonplaats: 'Kessel-Lo', prov: 'BE-VBR', src: 'Fluvius',
      s: -12 * DAY, e: 40 * DAY, prob: 'probable', g: point(4.72814, 50.88712),
      d: {
        desc: 'Aanleg van het warmtenet. Het fietspad is per fase deels open.', gevolg: 'Beperkte doorgang voor fietsers',
        street: 'Diestsesteenweg', vehicles: ['bicycle', 'pedestrian'], status: 'running', works: 'installationWork', upd: -6 * DAY,
      },
    },
    {
      // A named street that is closed for only eight days: listed, but no street page.
      id: 'GIPOD_2100014', cat: 'afsluiting', sub: 'roadClosed', sev: 3, title: 'Brabantdam dicht voor heraanleg',
      roadType: 'lokaal', gemeente: 'Gent', woonplaats: 'Gent', prov: 'BE-VOV', src: 'Stad Gent',
      s: -60 * MIN, e: 8 * DAY, closed: true, prob: 'certain', g: point(3.72914, 51.05012),
      d: {
        desc: 'De Brabantdam is afgesloten voor doorgaand verkeer.', detour: 'Volg de omleiding via de Vlaanderenstraat.',
        gevolg: 'Geen doorgang voor gemotoriseerd verkeer, uitgezonderd hulpdiensten', street: 'Brabantdam',
        dir: 'both', status: 'running', works: 'constructionWork', upd: -90 * MIN,
      },
    },
    {
      // Just outside every Flemish municipality (Brussels): no gemeente, no province, and no
      // consequence the mapping table knows, so the verdict is `onbekend`.
      id: 'GIPOD_2100015', cat: 'werk', sub: 'maintenanceWork', sev: 1, title: 'Herstel wegdek aan de gewestgrens',
      roadType: 'lokaal', prov: null, src: 'Fluvius', s: -5 * HOUR, e: 30 * HOUR, prob: 'probable',
      g: point(4.33714, 50.80214),
      d: { desc: 'Kleine herstelling aan het wegdek.', status: 'published', works: 'repairWork', upd: -5 * HOUR },
    },
    {
      // Closed for cyclists only: `dicht`, but not a closure for motorised traffic, so cat stays werk.
      id: 'GIPOD_2100016', cat: 'werk', sub: 'roadClosed', sev: 3, title: 'Fietspad Vaartdijk dicht',
      roadType: 'lokaal', gemeente: 'Leuven', woonplaats: 'Leuven', prov: 'BE-VBR', src: 'Stad Leuven',
      s: -3 * DAY, e: 11 * DAY, closed: true, prob: 'certain',
      g: line([[4.70512, 50.89014], [4.70118, 50.89912], [4.69614, 50.90814]]),
      d: {
        desc: 'Het fietspad langs de Vaart is dicht voor herstel van de oever. Autoverkeer kan gewoon door.',
        detour: 'Fietsers volgen de borden via de Kolonel Begaultlaan.', gevolg: 'Geen doorgang voor fietsers', street: 'Vaartdijk',
        vehicles: ['bicycle', 'moped'], dir: 'both', status: 'running', works: 'maintenanceWork', upd: -2 * DAY,
      },
    },
  ];
}

/** What the description says about traffic, by verdict. */
function trafficSentence(imp, street) {
  if (imp === 'dicht') return `De ${street} is afgesloten voor doorgaand verkeer; plaatselijk verkeer kan door.`;
  if (imp === 'rijbaan') return `De ${street} is in één richting afgesloten.`;
  return `Werken in de ${street}. Het verkeer wordt ter plaatse geregeld.`;
}

/**
 * Municipal GIPOD works, one per PLACES entry (deterministic rotation of work type, severity
 * and consequence). With `special` the entries of SPECIAL replace the ordinary hindrance.
 */
function municipalItems({ count, offset, idBase, startFn, special = false }) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const k = offset + i;
    const [woonplaats, gemeente, prov, lon, lat, street, owner] = PLACES[k % PLACES.length];
    const sub = WORK_SUBS[k % WORK_SUBS.length];
    const override = special && i < PLACES.length ? SPECIAL[k % PLACES.length] : undefined;
    const hasLanes = i % 3 === 0 && !override;
    const gevolg = override?.gevolg ?? (hasLanes ? FEWER_LANES : HINDER_GEVOLGEN[k % HINDER_GEVOLGEN.length]);
    const { imp } = gevolgVerdict(gevolg);
    const isClosure = imp === 'dicht' || imp === 'rijbaan';
    const byUtility = sub === 'installationWork' && !override;
    const src = byUtility ? UTILITIES[Math.floor(k / WORK_SUBS.length) % UTILITIES.length] : owner;
    const label = src === 'Aquafin' ? 'Rioleringswerken' : WORK_LABELS[sub];
    const times = startFn(i);
    out.push({
      id: `GIPOD_${idBase + i}`, cat: isClosure ? 'afsluiting' : 'werk', sub,
      // belgie/README.md: 3 for dicht, 2 for one direction or severe hindrance, 1 otherwise.
      sev: imp === 'dicht' ? 3 : imp === 'rijbaan' ? 2 : [1, 2, 2, 1, 1][k % 5],
      title: `${street}, ${woonplaats}`, roadType: 'lokaal', gemeente, woonplaats, prov, src,
      s: times.s, e: override?.days ? times.s + override.days * DAY : times.e,
      closed: imp === 'dicht' ? true : undefined, prob: i % 3 === 0 ? 'certain' : 'probable',
      g: point(lon + ((i % 5) - 2) * 0.0031, lat + ((i % 4) - 2) * 0.0024),
      d: {
        desc: `${label}. ${trafficSentence(imp, street)}`, gevolg, street,
        status: times.s <= 0 ? 'running' : 'published', works: sub, upd: times.upd,
        ...(i % 4 === 0 || isClosure ? { detour: 'Volg de omleidingsborden in de wijk.' } : {}),
        ...(hasLanes ? { lanes: { closed: 1, open: 1, total: 2 } } : {}),
      },
    });
  }
  return out;
}

export function activeItems() {
  return [
    ...highwayItems(),
    ...municipalItems({
      count: 25, offset: 0, idBase: 2100100, special: true,
      startFn: (i) => ({ s: -((i + 1) * 7 * HOUR), e: (i + 2) * 9 * HOUR, upd: -((i + 1) * 3 * HOUR) }),
    }),
  ];
}

export function plannedItems(nowMs) {
  const items = municipalItems({
    count: 17, offset: 7, idBase: 2200100,
    startFn: (i) => ({ s: (i + 1) * 33 * HOUR, e: (i + 1) * 33 * HOUR + 3 * DAY, upd: -((i + 1) * HOUR) }),
  });
  const nightlyStart = nowMs + 3 * DAY;
  items.push(
    {
      id: 'AWV_2200001_1', cat: 'werk', sub: 'resurfacingWork', sev: 3, title: 'E19 · nachtwerk tussen Rumst en Mechelen-Noord',
      road: 'E19', roadType: 'E', gemeente: 'Mechelen', woonplaats: 'Walem', prov: 'BE-VAN',
      src: 'Agentschap Wegen en Verkeer', s: 3 * DAY + 7 * HOUR, e: 13 * DAY, prob: 'certain',
      // Every lane is closed during the nightly periods: the road is dicht, not merely hindered.
      imp: 'dicht',
      g: line([[4.43512, 51.10114], [4.44818, 51.07812], [4.45914, 51.05618]]),
      d: {
        desc: 'Tien nachten na elkaar nieuw asfalt. Elke nacht van 21:00 tot 05:00 is de weg dicht.',
        detour: 'Omleiding via de A12 en de N16.', periods: nightlyPeriods(nightlyStart, 10, 21, 5),
        lanes: { closed: 2, total: 2 }, dir: 'positive', from: 'Rumst', to: 'Mechelen-Noord', status: 'published',
        works: 'resurfacingWork', upd: -18 * HOUR,
      },
    },
    {
      id: 'AWV_2200002_1', cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: 'R4 · weekendafsluiting bij Drongen',
      road: 'R4', roadType: 'R', gemeente: 'Gent', woonplaats: 'Drongen', prov: 'BE-VOV',
      src: 'Agentschap Wegen en Verkeer', s: 2 * DAY + 8 * HOUR, e: 4 * DAY + 4 * HOUR, closed: true, prob: 'certain',
      g: line([[3.65614, 51.07012], [3.66018, 51.05014], [3.66912, 51.03018]]),
      d: {
        desc: 'Van vrijdagavond tot maandagochtend is de R4 dicht in beide richtingen.',
        detour: 'Omleiding via de E40 en de B402.', lanes: { closed: 4, total: 4 }, dir: 'both',
        delay: 'betweenThirtyMinutesAndOneHour', status: 'published', works: 'constructionWork', upd: -2 * DAY,
      },
    },
    {
      id: 'GIPOD_2200003', cat: 'evenement', sub: 'marathon', sev: 3, title: 'Stadsloop Kortrijk',
      roadType: 'lokaal', gemeente: 'Kortrijk', woonplaats: 'Kortrijk', prov: 'BE-VWV', src: 'Stad Kortrijk',
      s: 9 * DAY + 5 * HOUR, e: 9 * DAY + 13 * HOUR, closed: true, prob: 'certain',
      g: point(3.26512, 50.82714),
      d: {
        desc: 'Het parcours loopt door de binnenstad. Veel straten zijn een deel van de dag dicht.', detour: 'Volg de omleiding via de R8.',
        gevolg: 'Geen doorgang voor gemotoriseerd verkeer, uitgezonderd hulpdiensten', street: 'Grote Markt',
        dir: 'both', status: 'published', works: 'marathon', upd: -5 * DAY,
        // Contract v4: the build-up hinders, the race itself closes the streets.
        tl: [
          [iso(nowMs + 9 * DAY + 5 * HOUR), iso(nowMs + 9 * DAY + 8 * HOUR), 'hinder'],
          [iso(nowMs + 9 * DAY + 8 * HOUR), iso(nowMs + 9 * DAY + 13 * HOUR), 'dicht'],
        ],
      },
    },
  );
  return items;
}

/** Verkeerscentrum, what is happening this minute: three jams and four incidents. */
export function liveItems() {
  return [
    {
      id: 'VC_5415104', cat: 'file', sub: 'stationaryTraffic', sev: 2, title: 'E313 · Hasselt-West → Hasselt-Zuid',
      road: 'E313', roadType: 'E', prov: 'BE-VLI', src: 'Vlaams Verkeerscentrum', s: -19 * MIN, e: null, prob: 'certain',
      g: line([[5.27214, 50.92212], [5.30918, 50.90564], [5.34012, 50.89668]]),
      d: { queueM: 4200, delay: 'betweenTenMinutesAndThirtyMinutes', delaySec: 1140, from: 'Hasselt-West', to: 'Hasselt-Zuid', dir: 'positive', status: 'active', upd: -4 * MIN },
    },
    {
      id: 'VC_5415110', cat: 'file', sub: 'slowTraffic', sev: 1, title: 'E314 · vanuit Aarschot',
      road: 'E314', roadType: 'E', prov: 'BE-VBR', src: 'Vlaams Verkeerscentrum', s: -32 * MIN, e: null, prob: 'certain',
      g: line([[4.89614, 50.94812], [4.84218, 50.95214], [4.78812, 50.93918], [4.73514, 50.92012]]),
      d: { queueM: 1800, delay: 'upToTenMinutes', delaySec: 420, from: 'Aarschot', to: 'Leuven', dir: 'negative', status: 'active', upd: -3 * MIN },
    },
    {
      id: 'VC_5415133', cat: 'file', sub: 'stationaryTraffic', sev: 3, title: 'E34 · richting Antwerpen',
      road: 'E34', roadType: 'E', prov: 'BE-VAN', src: 'Vlaams Verkeerscentrum', s: -47 * MIN, e: null, prob: 'certain',
      g: line([[4.73014, 51.24812], [4.65018, 51.23514], [4.57012, 51.22518], [4.50014, 51.21812]]),
      d: { queueM: 11500, delay: 'betweenThirtyMinutesAndOneHour', delaySec: 2760, from: 'Zoersel', to: 'Antwerpen-Oost', dir: 'positive', status: 'active', upd: -2 * MIN },
    },
    {
      id: 'VC_2300001', cat: 'incident', sub: 'accident', sev: 3, title: 'E403 · ongeval bij Rumbeke',
      road: 'E403', roadType: 'E', gemeente: 'Roeselare', woonplaats: 'Rumbeke', prov: 'BE-VWV',
      src: 'Vlaams Verkeerscentrum', s: -23 * MIN, e: null, prob: 'certain', g: point(3.17914, 50.92612),
      d: { desc: 'Ongeval op de rechterrijstrook. Hulpdiensten zijn ter plaatse.', lanes: { closed: 1, open: 1, total: 2 }, delay: 'upToTenMinutes', delaySec: 540, dir: 'positive', status: 'active', upd: -6 * MIN },
    },
    {
      id: 'VC_2300002', cat: 'incident', sub: 'brokenDownVehicle', sev: 1, title: 'E17 · pechgeval bij Waasmunster',
      road: 'E17', roadType: 'E', gemeente: 'Waasmunster', woonplaats: 'Waasmunster', prov: 'BE-VOV',
      src: 'Vlaams Verkeerscentrum', s: -8 * MIN, e: null, prob: 'certain', g: point(4.07214, 51.09012),
      d: { desc: 'Voertuig met pech op de pechstrook.', dir: 'negative', status: 'active', upd: -8 * MIN },
    },
    {
      id: 'VC_2300003', cat: 'incident', sub: 'generalObstruction', sev: 2, title: 'N9 · obstakel op de weg bij Sint-Kruis',
      road: 'N9', roadType: 'N', gemeente: 'Brugge', woonplaats: 'Sint-Kruis', prov: 'BE-VWV',
      src: 'Vlaams Verkeerscentrum', s: -14 * MIN, e: null, prob: 'certain', g: point(3.26114, 51.21012),
      d: { desc: 'Lading verloren op de rijbaan.', lanes: { closed: 1, total: 2 }, dir: 'positive', status: 'active', upd: -5 * MIN },
    },
    {
      id: 'VC_2300004', cat: 'incident', sub: 'vehicleObstruction', sev: 2, title: 'R0 · voertuig op de weg bij Lot',
      road: 'R0', roadType: 'R', gemeente: 'Beersel', woonplaats: 'Lot', prov: 'BE-VBR',
      src: 'Vlaams Verkeerscentrum', s: -11 * MIN, e: null, prob: 'certain', g: point(4.28214, 50.77012),
      d: { desc: 'Stilstaand voertuig op de linkerrijstrook.', lanes: { closed: 1, open: 2, total: 3 }, delay: 'upToTenMinutes', dir: 'negative', status: 'active', upd: -7 * MIN },
    },
  ];
}

/**
 * bruggen.json keeps its place in the file set, with an empty list: Flanders has no open feed
 * for bridge openings (belgie/README.md).
 */
export function bridges() {
  return [];
}
