/**
 * The "Share" button (web/src/ui/share.ts). On the Dutch sister site it only copied the link with a
 * small toast, which on a phone looked like nothing happened (reported 2026-10-20). It opens the
 * system share sheet and copies only where there is none.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { share } from './helpers/src.mjs';

// A real Street Manager closure of the fixture set (fixtures/data/gemeenten/shropshire.json, 9 Sep 2026).
const target = { url: 'https://www.roadworksengland.co.uk/#id=SM-ST045-3320417-02', title: 'Wyle Cop, Shrewsbury' };
const SITE = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));

function fakeEnv({ share: shareImpl, canShare, writeText } = {}) {
  const calls = { shared: [], copied: [], toasts: [] };
  const env = {
    share: shareImpl && (async (data) => { calls.shared.push(data); return shareImpl(data); }),
    canShare,
    writeText: writeText && (async (text) => { calls.copied.push(text); return writeText(text); }),
    toast: (message, kind = 'info') => calls.toasts.push({ message, kind }),
  };
  return { env, calls };
}

const abort = () => Object.assign(new Error('Share canceled'), { name: 'AbortError' });

describe('Share button', () => {
  it('opens the share sheet with the notice and its link when the phone has one', async () => {
    const { env, calls } = fakeEnv({ share: async () => {}, writeText: async () => {} });
    assert.equal(await share.shareLink(target, env), 'shared');
    assert.deepEqual(calls.shared, [{ title: 'Wyle Cop, Shrewsbury · Roadworks England', text: 'Wyle Cop, Shrewsbury', url: target.url }]);
    assert.deepEqual(calls.copied, []);
    assert.deepEqual(calls.toasts, []);
  });

  it('does nothing more when the visitor closes the share sheet', async () => {
    const { env, calls } = fakeEnv({ share: async () => { throw abort(); }, writeText: async () => {} });
    assert.equal(await share.shareLink(target, env), 'cancelled');
    assert.deepEqual(calls.copied, []);
    assert.deepEqual(calls.toasts, []);
  });

  it('copies the link with a clear toast when there is no share sheet (desktop)', async () => {
    const { env, calls } = fakeEnv({ writeText: async () => {} });
    assert.equal(await share.shareLink(target, env), 'copied');
    assert.deepEqual(calls.copied, [target.url]);
    assert.equal(calls.toasts.length, 1);
    assert.equal(calls.toasts[0].message, 'Link copied. Paste it into a message to share it.');
  });

  it('falls back to copying when the share sheet refuses for another reason', async () => {
    const { env, calls } = fakeEnv({ share: async () => { throw new Error('NotAllowedError'); }, writeText: async () => {} });
    assert.equal(await share.shareLink(target, env), 'copied');
    assert.deepEqual(calls.copied, [target.url]);
  });

  it('copies instead when the browser says it cannot share this', async () => {
    const { env, calls } = fakeEnv({ share: async () => {}, canShare: () => false, writeText: async () => {} });
    assert.equal(await share.shareLink(target, env), 'copied');
    assert.deepEqual(calls.shared, []);
  });

  it('says so when neither sharing nor copying works', async () => {
    const { env, calls } = fakeEnv({ writeText: async () => { throw new Error('denied'); } });
    assert.equal(await share.shareLink(target, env), 'failed');
    assert.equal(calls.toasts[0].kind, 'error');
    assert.equal(calls.toasts[0].message, "Sharing didn't work. Copy the link from the address bar.");
    const none = fakeEnv();
    assert.equal(await share.shareLink(target, none.env), 'failed');
  });

  it('shares a bare link under the site name when the notice has no title', () => {
    assert.deepEqual(share.shareData({ url: target.url, title: '  ' }), { title: 'Roadworks England', text: undefined, url: target.url });
  });

  it('names the site as site.config.json does', () => {
    assert.equal(share.SITE_NAME, SITE.name);
  });
});
