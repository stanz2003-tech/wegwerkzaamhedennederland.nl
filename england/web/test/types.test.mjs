/** Unit tests for web/src/data/types.ts (slugify, shard maths, file layout, constants). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { DETAIL_SHARDS as PIPELINE_SHARDS, shardOf } from '../../pipeline/src/output.js';
import { slugify as pipelineSlugify } from '../../pipeline/src/slug.js';
import { types } from './helpers/src.mjs';

const { CATEGORIES, DATA_FILES, DETAIL_SHARDS, REGIONS, ROAD_TYPES, SIDE_CLOSURE_SUBS, shardFromHashPrefix, slugify } = types;

const sha1 = (s) => createHash('sha1').update(s).digest('hex');

describe('slugify', () => {
  it('produces the slugs of pipeline/static (roads, areas, places)', () => {
    assert.equal(slugify('A1(M)'), 'a1-m');
    assert.equal(slugify('M25'), 'm25');
    // An apostrophe joins, as people type it ("kings lynn roadworks"): 9 December 2026.
    assert.equal(slugify("King's Lynn"), 'kings-lynn');
    assert.equal(slugify('Bishop’s Stortford'), 'bishops-stortford');
    assert.equal(slugify("St John's Road"), 'st-johns-road');
    assert.equal(slugify('Ashford (Surrey)'), 'ashford-surrey');
    assert.equal(slugify('Bristol, City of'), 'bristol-city-of');
    assert.equal(slugify('Stoke-on-Trent'), 'stoke-on-trent');
  });

  it('strips diacritics', () => {
    assert.equal(slugify('Ynys Môn'), 'ynys-mon');
    assert.equal(slugify('Café Lane'), 'cafe-lane');
  });

  it('collapses separators and trims them from both ends', () => {
    assert.equal(slugify('  M25   ·  J10 to J11  '), 'm25-j10-to-j11');
    assert.equal(slugify('--Leeds--'), 'leeds');
    assert.equal(slugify('St. Albans'), 'st-albans');
  });

  it('returns an empty string when nothing usable is left', () => {
    assert.equal(slugify(''), '');
    assert.equal(slugify('···'), '');
  });

  it('is idempotent and byte-for-byte the pipeline slug', () => {
    for (const input of ["King's Lynn", 'A1(M)', 'Ynys Môn', 'Bristol, City of', 'Newcastle upon Tyne', 'Southend-on-Sea']) {
      assert.equal(slugify(slugify(input)), slugify(input));
      assert.equal(slugify(input), pipelineSlugify(input), input);
    }
  });
});

describe('shardFromHashPrefix', () => {
  it('uses the first eight hex characters modulo 8', () => {
    assert.equal(shardFromHashPrefix('00000000'), 0);
    assert.equal(shardFromHashPrefix('00000007'), 7);
    assert.equal(shardFromHashPrefix('00000008'), 0);
    assert.equal(shardFromHashPrefix('ffffffff'), 7);
  });

  it('ignores everything after the first eight characters', () => {
    assert.equal(shardFromHashPrefix('0000001fdeadbeef'), shardFromHashPrefix('0000001f'));
  });

  it('agrees with the pipeline (england/pipeline/src/output.js shardOf)', () => {
    assert.equal(DETAIL_SHARDS, PIPELINE_SHARDS);
    // Real ids of the 1 December 2026 run: a permit, a National Highways event, a TfL disruption.
    for (const id of ['SM-5B100EVC169747-03', 'NH-00532305-001-A38', 'TIMS-200007', 'SM-5A001P-015522-02']) {
      const hex = sha1(id);
      assert.equal(shardFromHashPrefix(hex), Number.parseInt(hex.slice(0, 8), 16) % DETAIL_SHARDS, `shard for ${id}`);
      assert.equal(shardFromHashPrefix(hex), shardOf(id), `pipeline shard for ${id}`);
    }
  });

  it('stays inside the shard range and uses every shard', () => {
    const seen = new Set();
    for (let i = 0; i < 400; i++) {
      const shard = shardFromHashPrefix(sha1(`SM-${i}`));
      assert.ok(Number.isInteger(shard) && shard >= 0 && shard < DETAIL_SHARDS);
      seen.add(shard);
    }
    assert.equal(seen.size, DETAIL_SHARDS);
  });
});

describe('DATA_FILES', () => {
  it('names the fixed files as agreed, without the Dutch bridge file', () => {
    assert.equal(DATA_FILES.meta, 'meta.json');
    assert.equal(DATA_FILES.werkActueel, 'werk-actueel.geojson');
    assert.equal(DATA_FILES.werkGepland, 'werk-gepland.geojson');
    assert.equal(DATA_FILES.live, 'live.geojson');
    assert.equal(DATA_FILES.indexAll, 'index/all.json');
    assert.equal(DATA_FILES.manifest, 'manifest.json');
    assert.equal('bruggen' in DATA_FILES, false);
  });

  it('pads shard numbers to two digits', () => {
    assert.equal(DATA_FILES.detail(0), 'detail/00.json');
    assert.equal(DATA_FILES.detail(7), 'detail/07.json');
  });

  it('builds region index, road, area and minor-works paths', () => {
    assert.equal(DATA_FILES.indexProv('E12000007'), 'index/prov/E12000007.json');
    assert.equal(DATA_FILES.indexProv('_'), 'index/prov/_.json');
    assert.equal(DATA_FILES.road('a1-m'), 'roads/a1-m.json');
    assert.equal(DATA_FILES.gemeente('kent'), 'gemeenten/kent.json');
    assert.equal(DATA_FILES.minor('shropshire'), 'minor/shropshire.json');
  });
});

describe('constants', () => {
  it('has the five categories England produces (no queues, no bridge openings)', () => {
    assert.deepEqual([...CATEGORIES], ['werk', 'afsluiting', 'incident', 'evenement', 'overig']);
  });

  it('has the M/A/B road types and the local road', () => {
    assert.deepEqual([...ROAD_TYPES], ['M', 'A', 'B', 'lokaal']);
  });

  it('has the nine English regions with their ONS codes', () => {
    assert.equal(Object.keys(REGIONS).length, 9);
    assert.equal(REGIONS.E12000007, 'London');
    assert.equal(REGIONS.E12000008, 'South East');
    for (const code of Object.keys(REGIONS)) assert.match(code, /^E1200000[1-9]$/);
  });

  it('labels every side-closure sub in sentence case', () => {
    for (const label of Object.values(SIDE_CLOSURE_SUBS)) assert.match(label, /^[A-Z][a-z ]+$/);
    assert.equal(SIDE_CLOSURE_SUBS.exitSlipRoadClosed, 'Exit slip road closed');
  });

  it('uses 8 detail shards', () => {
    assert.equal(DETAIL_SHARDS, 8);
  });
});
