/**
 * ui/frame.ts: other sites may show Wegwerk inside their own page (Stan, 2026-12-21). On 18 Dec
 * AdSense counted page views of our ad code on intervalbv.sharepoint.com, a site that is not in the
 * account: ads in someone else's frame earn nothing and look like invalid traffic, and the ad
 * serving limit of 14 Dec was still on. So inside a frame there are no ads and no consent dialog,
 * except in Google's own AdSense preview, and the page reports which site framed it (no cookies,
 * only the host), so Stan can see which companies use it.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { frame } from './helpers/src.mjs';

const OWN = 'https://www.wegwerkzaamhedennederland.nl';

/** A window as ui/frame.ts reads it; `top` is a different object when the page is framed. */
function win({ framed = false, ancestors, referrer = '' } = {}) {
  const self = {};
  return {
    self,
    top: framed ? {} : self,
    location: { origin: OWN, ...(ancestors ? { ancestorOrigins: ancestors } : {}) },
    document: { referrer },
  };
}

describe('reading the frame (ui/frame.ts)', () => {
  it('a page on its own is not framed and may show ads', () => {
    const info = frame.readFrame(win({ referrer: 'https://www.google.com/' }));
    assert.equal(info.framed, false);
    assert.equal(frame.frameAllowsAds(info), true);
    assert.equal(frame.embedHost(info), null, 'nothing to report');
  });

  it('Interval SharePoint (18 Dec 2026): framed, no ads, reports the SharePoint host', () => {
    const info = frame.readFrame(win({ framed: true, ancestors: ['https://intervalbv.sharepoint.com'] }));
    assert.equal(info.framed, true);
    assert.equal(frame.frameAllowsAds(info), false);
    assert.equal(frame.embedHost(info), 'intervalbv.sharepoint.com');
  });

  it('reports the outermost site when frames are nested (Teams tab inside SharePoint)', () => {
    const info = frame.readFrame(
      win({ framed: true, ancestors: ['https://intervalbv.sharepoint.com', 'https://teams.microsoft.com'] }),
    );
    assert.equal(frame.embedHost(info), 'teams.microsoft.com');
  });

  it('without ancestorOrigins (Firefox) the referrer names the site around the frame', () => {
    const info = frame.readFrame(win({ framed: true, referrer: 'https://intranet.example.nl/verkeer/' }));
    assert.equal(frame.embedHost(info), 'intranet.example.nl');
    assert.equal(frame.frameAllowsAds(info), false);
  });

  it('a click inside the frame leaves only our own page as referrer: the host is unknown, still no ads', () => {
    const info = frame.readFrame(win({ framed: true, referrer: `${OWN}/gemeente/zwolle/` }));
    assert.equal(frame.embedHost(info), 'onbekend');
    assert.equal(frame.frameAllowsAds(info), false);
  });

  it("Google's AdSense preview may frame the site with ads, and is not counted as a user", () => {
    for (const origin of ['https://www.google.com', 'https://adsense.google.com']) {
      const info = frame.readFrame(win({ framed: true, ancestors: [origin] }));
      assert.equal(frame.frameAllowsAds(info), true, origin);
      assert.equal(frame.embedHost(info), null, origin);
    }
  });

  it('a look-alike of Google, or a Google page that frames anyone (Google Sites), is just another site', () => {
    for (const origin of ['https://google.com.evil.example', 'http://www.google.com', 'https://notgoogle.com', 'https://sites.google.com']) {
      const info = frame.readFrame(win({ framed: true, ancestors: [origin] }));
      assert.equal(frame.frameAllowsAds(info), false, origin);
    }
  });

  it('a third-party page that wraps the AdSense preview frame gets no ads either (review 2026-12-21)', () => {
    const info = frame.readFrame(win({ framed: true, ancestors: ['https://www.google.com', 'https://evil.example'] }));
    assert.equal(frame.frameAllowsAds(info), false);
    assert.equal(frame.embedHost(info), 'evil.example');
  });

  it('a window whose top cannot be read counts as framed', () => {
    const w = win();
    Object.defineProperty(w, 'top', {
      get() {
        throw new Error('SecurityError');
      },
    });
    assert.equal(frame.readFrame(w).framed, true);
  });
});

describe('the report to the counter (ui/frame.ts)', () => {
  it('sends the host and the path of the framed page, never the query or the hash', () => {
    const info = frame.readFrame(win({ framed: true, ancestors: ['https://intervalbv.sharepoint.com'] }));
    assert.deepEqual(JSON.parse(frame.embedPing(info, '/gemeente/zaanstad/?q=1#x')), {
      host: 'intervalbv.sharepoint.com',
      page: '/gemeente/zaanstad/',
    });
  });

  it('sends nothing for a page that is not framed, or for the AdSense preview', () => {
    assert.equal(frame.embedPing(frame.readFrame(win()), '/'), null);
    const preview = frame.readFrame(win({ framed: true, ancestors: ['https://www.google.com'] }));
    assert.equal(frame.embedPing(preview, '/'), null);
  });
});

