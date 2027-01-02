/**
 * Short notices kept by hand (src/data/page-notices.json), for what the data of the NDW does not say.
 * From 11 January 2027 the Westerscheldetunnel is filed as "weg dicht in beide richtingen" for four
 * months. That is right for whoever has no exemption, and it leaves out that there is one to ask for.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPageNotices, noticeHtml, noticesFrom } from '../scripts/lib/page-notices.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const quiet = () => {};
const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const modelAt = (iso) => buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), warn: quiet, now: new Date(iso) });
const SAMPLE = {
  paden: ['/weg/n62/'], tot: '2027-05-16', tekst: 'Alleen met een ontheffing <door> de tunnel.', bron: 'https://example.nl/bron',
  link: { tekst: 'Ontheffing aanvragen', href: 'https://example.nl/ontheffing?a=1&b=2' }, door: 'Test, 2026-12-26',
};

describe('noticeHtml', () => {
  const at = (iso, path = '/weg/n62/') => noticeHtml([SAMPLE], path, iso);

  it('is one paragraph with the text and its link, on its own pages only', () => {
    assert.equal(at('2026-12-26T06:00:00Z'), 'Alleen met een ontheffing &lt;door&gt; de tunnel. <a href="https://example.nl/ontheffing?a=1&amp;b=2" target="_blank" rel="noopener">Ontheffing aanvragen</a>');
    assert.equal(at('2026-12-26T06:00:00Z', '/weg/n61/'), '');
    assert.equal(noticeHtml([{ ...SAMPLE, link: undefined }], '/weg/n62/', '2026-12-26T06:00:00Z'), 'Alleen met een ontheffing &lt;door&gt; de tunnel.');
  });

  it('is gone after its last day', () => {
    assert.notEqual(at('2027-05-16T18:00:00Z'), '');
    assert.equal(at('2027-05-17T04:41:00Z'), '');
  });

  it('a notice with something missing is left out, and the build says so', () => {
    const warnings = [];
    const broken = [{ ...SAMPLE, tot: 'half mei' }, { ...SAMPLE, bron: undefined }, { ...SAMPLE, tekst: '' }, { ...SAMPLE, paden: '/weg/n62/' }, { ...SAMPLE, link: { tekst: 'x', href: 'javascript:alert(1)' } }, null];
    assert.deepEqual(noticesFrom({ mededelingen: [...broken, SAMPLE] }, (w) => warnings.push(w)), [SAMPLE]);
    assert.equal(warnings.length, broken.length);
    assert.deepEqual(noticesFrom({}, quiet), []);
  });
});

describe('the notices of the site', () => {
  const notices = loadPageNotices(WEB_ROOT, (w) => assert.fail(w));

  it('are short, have a public source, and stand on pages that exist', () => {
    const { byPath } = modelAt('2026-12-26T06:00:00Z');
    assert.ok(notices.length > 0);
    for (const n of notices) {
      assert.ok(n.tekst.length <= 200, n.tekst);
      for (const path of n.paden) assert.ok(['road', 'bridge'].includes(byPath.get(path)?.type), `${path} is a road, bridge or tunnel page`);
    }
  });

  it('the Westerscheldetunnel says above the answer who may pass, and stops saying it afterwards', () => {
    const page = (path, iso) => {
      const model = modelAt(iso);
      return renderPage(model.byPath.get(path), model, templates);
    };
    for (const path of ['/tunnel/westerscheldetunnel/', '/weg/n62/']) {
      const html = page(path, '2026-12-26T06:00:00Z');
      const [, notice = ''] = /<\/header>\s*<p class="entity-notice">([\s\S]*?)<\/p>\s*<section class="entity-forecast"/.exec(html) ?? [];
      assert.match(notice, /^Van 11 januari tot half mei 2027 mag je alleen met een ontheffing door de Westerscheldetunnel\./, path);
      assert.match(notice, /<a href="https:\/\/www\.werkaandetunnel\.nl\/ontheffing-aanvragen\/"/);
      assert.doesNotMatch(page(path, '2027-06-01T06:00:00Z'), /entity-notice/);
    }
    assert.doesNotMatch(page('/tunnel/coentunnel/', '2026-12-26T06:00:00Z'), /entity-notice/);
  });
});
