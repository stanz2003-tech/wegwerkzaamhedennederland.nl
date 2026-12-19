/**
 * Vite dev plugin: renders the generated routes on request from the source templates, so
 * `npm run dev` serves /road/m25/, /area/kent/, /roadworks/kings-lynn/, /about/ … (and
 * /entity-pages.json) without a build step. Templates, content and the registries are re-read on
 * every request (dev only). There is no snapshot and there are no street pages in dev: those need
 * the data files the build reads. Inert during `vite build`.
 */

import { dirname, join } from 'node:path';

import { loadPartials, loadTemplates } from './lib/render.mjs';
import {
  ENTITY_MANIFEST_FILE, GUIDE_ROUTES, LIST_ROUTES, NOT_FOUND_SLUG, PAGE_TYPES, STATIC_ROUTES, buildEntityManifest, buildModel, notFoundPage, renderPage,
} from './lib/pages.mjs';

/** An entity prefix on its own (/road/) goes to its overview page. */
const ENTITY_PREFIXES = new Map([
  ['road', '/roads/'],
  ['area', '/areas/'],
  ['roadworks', '/places/'],
  ['region', '/areas/'],
  ['street', '/places/'],
]);
const FLAT_ROUTES = new Set([...LIST_ROUTES.map((r) => r.path), ...STATIC_ROUTES.map((r) => r.path)]);
const GUIDE_PATHS = new Set(GUIDE_ROUTES.map((r) => r.path));

/** A page-shaped request: ends in a slash, is not the app root and carries no file extension. */
const PAGE_LIKE_RE = /^\/[^.]+\/$/;

/** `{ path }` when `pathname` is `canonical`, else `{ redirect }` to it. */
const canonicalOf = (pathname, canonical) => (pathname === canonical ? { path: canonical } : { redirect: canonical });

/**
 * Classify a pathname: `{ path }` to render, `{ redirect }` for the canonical form,
 * `{ notFound: true }` for a page-shaped request that matches nothing, or `null` to let
 * Vite handle it (assets, `/`, `/data/…`, `/@vite/…`).
 */
export function matchRoute(pathname) {
  if (pathname === '/404.html') return { path: '/404.html' };
  const flat = /^\/([a-z-]+)\/?$/.exec(pathname);
  if (flat) {
    const withSlash = `/${flat[1]}/`;
    if (FLAT_ROUTES.has(withSlash)) return canonicalOf(pathname, withSlash);
    if (ENTITY_PREFIXES.has(flat[1])) return { redirect: ENTITY_PREFIXES.get(flat[1]) };
    return PAGE_LIKE_RE.test(pathname) ? { notFound: true } : null;
  }
  const guide = /^\/help\/([a-z-]+)\/?$/.exec(pathname);
  if (guide && GUIDE_PATHS.has(`/help/${guide[1]}/`)) return canonicalOf(pathname, `/help/${guide[1]}/`);
  const entity = /^\/(road|area|roadworks|region)\/([^/]+)\/?$/.exec(pathname);
  if (entity) return canonicalOf(pathname, `/${entity[1]}/${entity[2]}/`);
  const street = /^\/street\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (street) return canonicalOf(pathname, `/street/${street[1]}/${street[2]}/`);
  // /road/m25/unknown/, /something/else/ … — a page URL that does not exist.
  if (PAGE_LIKE_RE.test(pathname) && !pathname.startsWith('/data/')) return { notFound: true };
  return null;
}

function sendJson(res, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/** Renders one page from the source templates and the current model. */
async function renderRoute({ server, route, pathname, url, req, res, modelOpts, warn }) {
  const model = buildModel(modelOpts);
  const templatesDir = join(modelOpts.webRoot, 'templates');
  const { templates, missing } = loadTemplates(templatesDir, loadPartials(templatesDir, { warn }), PAGE_TYPES);
  const page = (route.path && model.byPath.get(route.path)) ?? notFoundPage(model, pathname);
  if (!templates[page.type]) throw new Error(`templates/${page.type}.html is missing (also missing: ${missing.join(', ') || 'none'})`);
  const html = await server.transformIndexHtml(url.pathname, renderPage(page, model, templates), req.originalUrl);
  res.statusCode = page.slug === NOT_FOUND_SLUG ? 404 : 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

/** The decoded request path, or null when the URL cannot be read. */
function pathOf(req) {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    return { url, pathname: decodeURIComponent(url.pathname) };
  } catch {
    return null;
  }
}

export function devPagesPlugin() {
  return {
    name: 'roadworks:dev-pages',
    apply: 'serve',
    configureServer(server) {
      const webRoot = server.config.root;
      const logger = server.config.logger;
      const warn = (msg) => logger.warn(msg);
      const modelOpts = { webRoot, staticDir: join(dirname(webRoot), 'pipeline', 'static'), warn };

      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const parsed = pathOf(req);
        if (!parsed) return next();
        const { url, pathname } = parsed;
        // The build writes this file into dist; in dev it comes from the same model.
        if (pathname === `/${ENTITY_MANIFEST_FILE}`) return sendJson(res, JSON.stringify(buildEntityManifest(buildModel(modelOpts))));
        const route = matchRoute(pathname);
        if (!route) return next();
        if (route.redirect) {
          res.statusCode = 301;
          res.setHeader('Location', route.redirect + url.search);
          return res.end();
        }
        try {
          await renderRoute({ server, route, pathname, url, req, res, modelOpts, warn });
        } catch (err) {
          logger.error(`[dev-pages] ${pathname}: ${err.stack ?? err.message}`);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(`Error rendering ${pathname}\n\n${err.stack ?? err.message}\n`);
        }
      });
    },
  };
}
