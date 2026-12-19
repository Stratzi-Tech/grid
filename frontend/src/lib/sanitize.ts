import DOMPurify from 'dompurify';

/**
 * Inline styles are limited to a text colour, a highlight colour and, on paragraphs and
 * headings, the text's alignment, which is all the editor produces. Anything else in a `style` attribute (positioning, sizes, the long runs
 * of CSS variables that come with text pasted from a web page) is dropped: it can restyle
 * or cover the page, and none of it is meant to be there.
 */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|[a-z]{3,20})$/i;
const ALLOWED_STYLE_PROPERTIES = new Set(['color', 'background-color']);

const SAFE_ALIGN = /^(left|center|right)$/i;
const ALIGNABLE = /^(P|H[1-4])$/;

function keepSafeStyles(style: string, tagName: string): string {
  return style
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => {
      const colon = declaration.indexOf(':');
      if (colon === -1) return false;
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const value = declaration.slice(colon + 1).trim();
      if (property === 'text-align') return ALIGNABLE.test(tagName) && SAFE_ALIGN.test(value);
      return ALLOWED_STYLE_PROPERTIES.has(property) && SAFE_COLOR.test(value);
    })
    .join('; ');
}

let hooked = false;
function ensureHook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!('hasAttribute' in node) || !node.hasAttribute('style')) return;
    const cleaned = keepSafeStyles(node.getAttribute('style') || '', node.tagName);
    if (cleaned) node.setAttribute('style', cleaned);
    else node.removeAttribute('style');
  });
}

/**
 * Clean rich-text HTML before it is injected into the DOM.
 *
 * Ticket descriptions and comments are stored as HTML, so they must be sanitized on the way
 * into the page — stripping anything executable such as <script>, inline event handlers like
 * onerror, and javascript: URLs — while keeping normal formatting (bold, lists, tables,
 * links, …). This neutralizes both new input and any payload already stored in the database.
 *
 * DOMPurify needs a browser DOM. These views are client-only, but during server-side
 * rendering there is no `window`, so we return an empty string and let the client render
 * the sanitized HTML after hydration (the content only appears on client interaction).
 */
export function sanitizeHtml(dirty: string | null | undefined): string {
  if (!dirty) return '';
  if (typeof window === 'undefined') return '';
  ensureHook();
  return DOMPurify.sanitize(dirty, { USE_PROFILES: { html: true } });
}
