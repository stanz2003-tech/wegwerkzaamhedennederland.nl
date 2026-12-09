/**
 * Vite dev plugin: renders the generated routes on request from the source templates, so
 * `npm run dev` serves /weg/e40/, /plaats/ledeberg/, /over/ … (and /entity-pages.json,
 * /road-lines/<slug>.json) without a build step. Templates and content are re-read on every
 * request (dev only). Inert during `vite build`.
 *
 * Without the registries of the pipeline the dev server falls back to fixtures/lists (a small part
 * of Flanders) and says so; the build never does.
 */

import { dirname, join } from 'node:path';

import { loadPartials, loadTemplates } from './lib/render.mjs';
import {
  ENTITY_MANIFEST_FILE, GUIDE_ROUTES, LIST_ROUTES, NOT_FOUND_SLUG, PAGE_TYPES, STATIC_ROUTES, buildEntityManifest, buildModel, notFoundPage, renderPage,
} from './lib/pages.mjs';
import { copyLists, roadCoursesWithSource } from './lib/lists.mjs';

const ENTITY_PREFIXES = new Map([
  ['weg', '/wegen/'],
  ['plaats', '/plaatsen/'],
  ['gemeente', '/plaatsen/'],
  ['provincie', '/plaatsen/'],
]);
const FLAT_ROUTES = new Set([...LIST_ROUTES.map((r) => r.path), ...STATIC_ROUTES.map((r) => r.path)]);
const GUIDE_PATHS = new Set(GUIDE_ROUTES.map((r) => r.path));

/** The course of one road for the map's road mode (the build writes these files into dist). */
const ROAD_LINE_RE = new RegExp('^/road-lines/([a-z0-9-]+)[.]json$');

/** A page-shaped request: ends in a slash, is not the app root and carries no file extension. */
const PAGE_LIKE_RE = /^\/[^.]+\/$/;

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
    if (FLAT_ROUTES.has(withSlash)) return pathname === withSlash ? { path: withSlash } : { redirect: withSlash };
    if (ENTITY_PREFIXES.has(flat[1])) return { redirect: ENTITY_PREFIXES.get(flat[1]) };
    return PAGE_LIKE_RE.test(pathname) ? { notFound: true } : null;
  }
  const guide = /^\/uitleg\/([a-z-]+)\/?$/.exec(pathname);
  if (guide && GUIDE_PATHS.has(`/uitleg/${guide[1]}/`)) {
    const canonical = `/uitleg/${guide[1]}/`;
    return pathname === canonical ? { path: canonical } : { redirect: canonical };
  }
  const entity = /^\/(weg|plaats|gemeente|provincie|straat)\/([^/]+)\/?$/.exec(pathname);
  if (entity) {
    const canonical = `/${entity[1]}/${entity[2]}/`;
    return pathname === canonical ? { path: canonical } : { redirect: canonical };
  }
  // /weg/e40/onbekend/, /iets/anders/ … — a page URL that does not exist.
  if (PAGE_LIKE_RE.test(pathname) && !pathname.startsWith('/data/') && !pathname.startsWith('/lists/')) {
    return { notFound: true };
  }
  return null;
}

export function devPagesPlugin() {
  return {
    name: 'wegwerk:dev-pages',
    apply: 'serve',
    configureServer(server) {
      const webRoot = server.config.root;
      const repoRoot = dirname(webRoot);
      const logger = server.config.logger;
      const warn = (msg) => logger.warn(msg);
      const fallbackDir = join(webRoot, 'fixtures', 'lists');
      const model = () => buildModel({ webRoot, repoRoot, fallbackDir, warn });

      try {
        copyLists({ repoRoot, webRoot, fallbackDir, destDir: join(webRoot, 'public', 'lists'), warn });
      } catch (err) {
        warn(`[dev-pages] statische lijsten niet gekopieerd: ${err.message}`);
      }

      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        let url;
        try {
          url = new URL(req.url ?? '/', 'http://localhost');
        } catch {
          return next();
        }
        let pathname;
        try {
          pathname = decodeURIComponent(url.pathname);
        } catch {
          return next();
        }
        if (pathname === `/${ENTITY_MANIFEST_FILE}`) {
          // The build writes this file into dist; in dev it comes from the same model.
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(buildEntityManifest(model())));
          return;
        }
        const roadLine = ROAD_LINE_RE.exec(pathname);
        if (roadLine) {
          // The build writes these files into dist; in dev they come from the same registry.
          const { lists } = model();
          const road = lists.roads.find((r) => r.slug === roadLine[1]);
          const { courses, source } = roadCoursesWithSource({ dirs: lists.dirs, roads: road ? [road] : [], warn });
          const lines = road ? courses.get(road.slug) : null;
          if (!lines?.length) return next();
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ road: road.road, source, lines }));
          return;
        }
        const route = matchRoute(pathname);
        if (!route) return next();
        if (route.redirect) {
          res.statusCode = 301;
          res.setHeader('Location', route.redirect + url.search);
          res.end();
          return;
        }
        try {
          const built = model();
          const templatesDir = join(webRoot, 'templates');
          const partials = loadPartials(templatesDir, { warn });
          const { templates, missing } = loadTemplates(templatesDir, partials, PAGE_TYPES);
          const page = (route.path && built.byPath.get(route.path)) ?? notFoundPage(built, pathname);
          if (!templates[page.type]) {
            throw new Error(`templates/${page.type}.html ontbreekt (ook ontbrekend: ${missing.join(', ') || '–'})`);
          }
          const raw = renderPage(page, built, templates);
          const html = await server.transformIndexHtml(url.pathname, raw, req.originalUrl);
          res.statusCode = page.slug === NOT_FOUND_SLUG ? 404 : 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(html);
        } catch (err) {
          logger.error(`[dev-pages] ${pathname}: ${err.stack ?? err.message}`);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(`Fout bij het renderen van ${pathname}\n\n${err.stack ?? err.message}\n`);
        }
      });
    },
  };
}
