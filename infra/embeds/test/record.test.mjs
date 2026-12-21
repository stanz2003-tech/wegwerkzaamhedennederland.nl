/**
 * Tests for the embed counter (infra/embeds): since 2026-12-21 every site may frame Wegwerk, and a
 * framed page tells this Worker which site it stands in (web/src/ui/frame.ts). Stan uses the list
 * to find companies that use the site, like Interval BV on its SharePoint (18 Dec 2026). Only the
 * host, our page and a daily count are kept: no IP address, no cookie, nothing about the reader.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ALLOWED_ORIGINS, parsePing, utcDay } from '../record.mjs';
import worker from '../worker.mjs';

const SITE = 'https://www.wegwerkzaamhedennederland.nl';
const body = (o) => JSON.stringify(o);

describe('parsePing (infra/embeds/record.mjs)', () => {
  it('accepts every page shape of the site', () => {
    for (const page of ['/', '/afsluitingen/', '/gemeente/zwolle/', '/straat/europalaan-utrecht/']) {
      assert.equal(parsePing(body({ host: 'a.example', page }), SITE)?.page, page);
    }
  });

  it('accepts what the framed page sends from our own site', () => {
    assert.deepEqual(parsePing(body({ host: 'intervalbv.sharepoint.com', page: '/gemeente/zaanstad/' }), SITE), {
      host: 'intervalbv.sharepoint.com',
      page: '/gemeente/zaanstad/',
    });
  });

  it('keeps "onbekend" (a frame whose site the browser does not tell) and lowercases hosts', () => {
    assert.equal(parsePing(body({ host: 'onbekend', page: '/' }), SITE)?.host, 'onbekend');
    assert.equal(parsePing(body({ host: 'Intranet.Example.NL:8443', page: '/' }), SITE)?.host, 'intranet.example.nl:8443');
  });

  it('refuses a request that does not come from our own pages', () => {
    const ok = body({ host: 'a.example', page: '/' });
    assert.equal(parsePing(ok, 'https://evil.example'), null);
    assert.equal(parsePing(ok, null), null);
    assert.ok(ALLOWED_ORIGINS.includes(SITE));
  });

  it('refuses junk: no JSON, a host with a path or spaces, a page that is not a path, too long', () => {
    for (const raw of [
      'nope',
      body({ host: 'a.example/x', page: '/' }),
      body({ host: 'a b', page: '/' }),
      body({ host: '', page: '/' }),
      body({ host: 'a.example', page: 'https://a.example/' }),
      body({ host: 'a.example', page: '/x?y=1' }),
      body({ host: 'a.example', page: `/${'x'.repeat(300)}` }),
      body({ host: `${'a'.repeat(260)}.nl`, page: '/' }),
      body({ host: 'a.example' }),
      body({ host: 'a.example', page: '/../etc/' }),
      body({ host: 'a.example', page: '/a/b/c/d/' }),
      body({ host: 'a.example', page: '/Gemeente/Zwolle/' }),
      body({ host: 'a.example', page: '/', pad: 'x'.repeat(600) }),
    ]) {
      assert.equal(parsePing(raw, SITE), null, raw);
    }
  });

  it('does not count our own sites framing themselves', () => {
    assert.equal(parsePing(body({ host: 'www.wegwerkzaamhedennederland.nl', page: '/' }), SITE), null);
    assert.equal(parsePing(body({ host: 'wegwerkzaamhedennederland.nl', page: '/' }), SITE), null);
  });

  it('counts per UTC day', () => {
    assert.equal(utcDay(new Date('2026-12-21T23:30:00Z')), '2026-12-21');
  });
});

/** A D1 binding that records the statements it runs. */
function fakeDb() {
  const runs = [];
  return {
    runs,
    prepare: (sql) => ({ bind: (...args) => ({ run: async () => runs.push({ sql, args }) }) }),
  };
}

describe('the Worker (infra/embeds/worker.mjs)', () => {
  const ping = (init) => new Request(`${SITE}/api/ingesloten`, { method: 'POST', headers: { origin: SITE }, ...init });

  it('stores a valid ping as one upsert and answers 204', async () => {
    const DB = fakeDb();
    const res = await worker.fetch(ping({ body: body({ host: 'intervalbv.sharepoint.com', page: '/' }) }), { DB });
    assert.equal(res.status, 204);
    assert.equal(DB.runs.length, 1);
    assert.match(DB.runs[0].sql, /ON CONFLICT\(day, host, page\) DO UPDATE SET hits = hits \+ 1/);
    assert.deepEqual(DB.runs[0].args.slice(1, 3), ['intervalbv.sharepoint.com', '/']);
  });

  it('answers 400 to junk, 405 to anything but POST and 413 to a large body, and stores nothing', async () => {
    const DB = fakeDb();
    const big = 'x'.repeat(2000);
    assert.equal((await worker.fetch(ping({ body: big, headers: { origin: SITE, 'content-length': String(big.length) } }), { DB })).status, 413);
    assert.equal((await worker.fetch(ping({ body: 'x' }), { DB })).status, 400);
    assert.equal((await worker.fetch(new Request(`${SITE}/api/ingesloten`), { DB })).status, 405);
    assert.equal(DB.runs.length, 0);
  });

  it('a database error still answers the page quietly (the page never waits on the counter)', async () => {
    const DB = { prepare: () => ({ bind: () => ({ run: async () => Promise.reject(new Error('D1 down')) }) }) };
    const errors = [];
    const orig = console.error;
    console.error = (m) => errors.push(m);
    try {
      const res = await worker.fetch(ping({ body: body({ host: 'a.example', page: '/' }) }), { DB });
      assert.equal(res.status, 204);
      assert.equal(errors.length, 1, 'but the failure is logged');
    } finally {
      console.error = orig;
    }
  });
});

describe('wrangler.toml and the schema', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

  it('listens only on /api/ingesloten of the www host, with no workers.dev address', () => {
    assert.match(toml, /pattern = "www\.wegwerkzaamhedennederland\.nl\/api\/ingesloten"/);
    assert.match(toml, /^workers_dev = false$/m);
  });

  it('has the D1 binding the Worker uses, and the table the upsert needs', () => {
    assert.match(toml, /binding = "DB"/);
    assert.match(schema, /PRIMARY KEY \(day, host, page\)/);
    assert.doesNotMatch(schema, /^\s*(ip|ip_address|user_agent)\s/im, 'no IP address or browser column');
  });
});
