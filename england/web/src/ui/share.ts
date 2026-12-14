/**
 * The "Share" button of an open notice. On a phone it opens the system share sheet (WhatsApp,
 * Messages, Mail …); copying the link with only a small toast looked on a phone as if nothing
 * happened. Where the browser has no share sheet (most desktops) the link goes to the clipboard.
 */
import { showToast } from './toast';

/**
 * The site's name (site.config.json `name`; test/share.test.mjs keeps the two equal). Not imported:
 * the build and the tests load this module in Node, which reads no JSON outside src/.
 */
export const SITE_NAME = 'Roadworks England';

export interface ShareTarget {
  url: string;
  /** What the notice is about, e.g. "Wyle Cop, Shrewsbury". */
  title: string;
}

/** The browser features this needs, injectable for tests. */
export interface ShareEnv {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  writeText?: (text: string) => Promise<void>;
  toast: (message: string, kind?: 'info' | 'error') => void;
}

export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

export const COPIED_TOAST = 'Link copied. Paste it into a message to share it.';
export const SHARE_FAILED_TOAST = "Sharing didn't work. Copy the link from the address bar.";

export function browserShareEnv(): ShareEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    share: typeof nav?.share === 'function' ? nav.share.bind(nav) : undefined,
    canShare: typeof nav?.canShare === 'function' ? nav.canShare.bind(nav) : undefined,
    writeText: nav?.clipboard ? (text) => nav.clipboard.writeText(text) : undefined,
    toast: showToast,
  };
}

/** Text for the share sheet: the notice first, so the chat preview says what it is. */
export function shareData(target: ShareTarget): ShareData {
  const title = target.title.trim();
  return { title: title ? `${title} · ${SITE_NAME}` : SITE_NAME, text: title || undefined, url: target.url };
}

export async function shareLink(target: ShareTarget, env: ShareEnv = browserShareEnv()): Promise<ShareOutcome> {
  const data = shareData(target);
  if (env.share && (!env.canShare || env.canShare(data))) {
    try {
      await env.share(data);
      return 'shared';
    } catch (err) {
      // Closing the share sheet is a choice, not an error: no toast.
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
      // Anything else (no user activation, blocked by policy): fall through to copying.
    }
  }
  try {
    if (!env.writeText) throw new Error('no clipboard');
    await env.writeText(target.url);
    env.toast(COPIED_TOAST);
    return 'copied';
  } catch {
    env.toast(SHARE_FAILED_TOAST, 'error');
    return 'failed';
  }
}
