/**
 * Is this page shown inside another site's page, and whose? Since 2026-12-21 every site may frame
 * Wegwerk (`frame-ancestors *` in public/_headers): companies put it on their intranet, as Interval
 * BV did on its SharePoint on 18 Dec 2026. Inside a frame the page shows no ads and loads no consent
 * dialog (ui/ads.ts): AdSense counted our ad code on that SharePoint as page views of a site that is
 * not in the account, and ads in someone else's frame earn nothing while they look like invalid
 * traffic. Google's own AdSense preview, which frames the site to show ad placements, keeps them.
 * The framed page reports the host of the site around it to a counter (ui/embed-bar.ts,
 * infra/embeds), so Stan can see which companies use it. No cookies, nothing about the reader.
 *
 * Pure: reads only the window it is given, so node:test can run it (test/embed-frame.test.mjs).
 */

/** The parts of `window` this module reads. */
export interface FrameWindow {
  self: unknown;
  top: unknown;
  location: {
    origin: string;
    /** Chromium and Safari: the origins of the frames around this one, innermost first. */
    ancestorOrigins?: { readonly length: number; readonly [index: number]: string };
  };
  document: { referrer: string };
}

export interface FrameInfo {
  framed: boolean;
  /** The origin directly around this frame; null when the browser does not tell. */
  parent: string | null;
  /** The outermost origin (the page the reader actually has open); null when unknown. */
  top: string | null;
}

/** Reported when a frame does not know the site around it (Firefox, after a click inside the frame). */
export const UNKNOWN_HOST = 'onbekend';

/** `https://x.example` for a URL, or null for anything that is not an http(s) URL. */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * The hosts of Google's AdSense pages that show the site in a frame for the ad preview. Not every
 * *.google.com: on sites.google.com anyone can frame any page (review 2026-12-21).
 */
export const AD_PREVIEW_HOSTS: readonly string[] = ['www.google.com', 'adsense.google.com'];

/** True for one of Google's AdSense preview pages over https. */
export function isAdPreviewOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    return u.protocol === 'https:' && u.port === '' && AD_PREVIEW_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** Google's preview: both the frame around us and the page the reader has open are AdSense's. */
function isAdPreview(info: FrameInfo): boolean {
  return isAdPreviewOrigin(info.parent) && isAdPreviewOrigin(info.top);
}

function isFramed(win: FrameWindow): boolean {
  try {
    return win.self !== win.top;
  } catch {
    return true; // a top we may not even look at is someone else's page
  }
}

/** Reads whether `win` is framed and by which origins. */
export function readFrame(win: FrameWindow): FrameInfo {
  if (!isFramed(win)) return { framed: false, parent: null, top: null };
  const own = win.location.origin;
  const ancestors = win.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    return { framed: true, parent: ancestors[0] ?? null, top: ancestors[ancestors.length - 1] ?? null };
  }
  // No ancestorOrigins (Firefox): the first page in a frame has the framing page as referrer.
  const fromReferrer = originOf(win.document.referrer);
  const outside = fromReferrer && fromReferrer !== own ? fromReferrer : null;
  return { framed: true, parent: outside, top: outside };
}

/** Ads (and with them Google's consent dialog) only outside frames, or in Google's own preview. */
export function frameAllowsAds(info: FrameInfo): boolean {
  return !info.framed || isAdPreview(info);
}

/**
 * The host to report for this page, `UNKNOWN_HOST` when framed by a site the browser does not
 * name, or null when there is nothing to report (not framed, or Google's preview).
 */
export function embedHost(info: FrameInfo): string | null {
  if (!info.framed || isAdPreview(info)) return null;
  if (!info.top) return UNKNOWN_HOST;
  try {
    return new URL(info.top).host;
  } catch {
    return UNKNOWN_HOST;
  }
}

/** The body for the counter (infra/embeds): host and path, never the query or the hash. Null: send nothing. */
export function embedPing(info: FrameInfo, pathname: string): string | null {
  const host = embedHost(info);
  if (!host) return null;
  const page = pathname.split(/[?#]/)[0] || '/';
  return JSON.stringify({ host, page });
}
