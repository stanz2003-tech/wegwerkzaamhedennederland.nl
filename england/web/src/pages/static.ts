/**
 * Entry script for the static content pages (template `templates/static.html`): /about/, /faq/,
 * /help/ and its guides, /whats-new/, /privacy/, /cookies/, /disclaimer/, /data-sources/,
 * /contact/ and the 404 page.
 *
 * No data is needed here. `bootPage()` mounts the shared chrome (topbar with theme toggle,
 * footer cookie link, ad slot, analytics) and makes `<details>` blocks deep-linkable; the only
 * extra is the "last updated" stamp for templates that carry an `#entity-updated` element.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/pages.css';

import { bootPage, stampUpdated } from '../ui/page-boot';

const boot = bootPage();

void boot.meta.then(stampUpdated);
