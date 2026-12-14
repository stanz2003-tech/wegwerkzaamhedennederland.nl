/**
 * The page scripts read their facts from `<body data-…>`, which the templates write. A name that
 * differs on one side fails silently: `bodyAttr` returns undefined and the page quietly does less.
 *
 * 14 Dec 2026: after the English port the templates wrote `data-area-slug`, `data-area`,
 * `data-region` and `data-region-code`, while the scripts still read the Dutch site's
 * `gemeenteSlug`, `gemeente`, `prov` and `provCode`. Every street page said "The current notices
 * couldn't be loaded", every region page listed all of England, and place pages fell back to the
 * full index without their lines.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/** Which templates boot which page script. */
const SCRIPT_TEMPLATES = {
  'src/pages/entity-page.ts': ['templates/place.html', 'templates/street.html', 'templates/road.html'],
  'src/pages/list.ts': ['templates/list.html', 'templates/region.html'],
  'src/pages/place.ts': ['templates/place.html'],
  'src/pages/road.ts': ['templates/road.html'],
  'src/pages/street.ts': ['templates/street.html'],
};

/** `data-area-slug` → `areaSlug`, as `HTMLElement.dataset` names it. */
const camel = (attr) => attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function bodyAttrsOf(template) {
  const body = read(template).match(/<body\b[^>]*>/);
  assert.ok(body, `${template} has a <body> tag`);
  return new Set([...body[0].matchAll(/\bdata-([a-z][a-z-]*)=/g)].map((m) => camel(m[1])));
}

function readsOf(script) {
  return [...new Set([...read(script).matchAll(/bodyAttr\('([A-Za-z]+)'\)/g)].map((m) => m[1]))];
}

describe('page scripts read the body attributes their templates write', () => {
  for (const [script, templates] of Object.entries(SCRIPT_TEMPLATES)) {
    it(script, () => {
      const written = new Set(templates.flatMap((t) => [...bodyAttrsOf(t)]));
      const missing = readsOf(script).filter((name) => !written.has(name));
      assert.deepEqual(missing, [], `${script} reads ${missing.join(', ')}, which ${templates.join(' / ')} never write`);
    });
  }

  it('every script that reads a body attribute is in the list above', () => {
    const callers = [];
    const walk = (dir) => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (rel.endsWith('.ts') && /bodyAttr\('/.test(read(rel))) callers.push(rel);
      }
    };
    walk('src');
    assert.deepEqual(callers.filter((f) => !(f in SCRIPT_TEMPLATES)).sort(), []);
  });
});
