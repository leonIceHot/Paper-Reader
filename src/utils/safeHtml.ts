import type DOMPurifyType from 'dompurify';

let domPurifyPromise: Promise<typeof DOMPurifyType> | null = null;

function loadDOMPurify(): Promise<typeof DOMPurifyType> {
  domPurifyPromise ??= import('dompurify').then((mod) => (mod.default ?? mod) as typeof DOMPurifyType);
  return domPurifyPromise;
}

const ALLOWED_ELEMENTS = [
  'p',
  'b',
  'i',
  'strong',
  'em',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'h2',
  'h3',
  'h4',
  'br',
  'blockquote',
  'span',
  'hr',
];

const ALLOWED_ATTRIBUTES = ['class'];

interface ElementWithSetHTML extends HTMLElement {
  setHTML?: (
    input: string,
    options?: { sanitizer?: { elements?: string[]; attributes?: string[] } }
  ) => void;
}

/**
 * Safely sanitizes and inserts HTML using the native Sanitizer API (`setHTML`)
 * when supported, falling back to code-split DOMPurify with matching rules.
 */
export async function safeSetHTML(el: HTMLElement, html: string): Promise<void> {
  const target = el as ElementWithSetHTML;
  if ('setHTML' in Element.prototype && typeof target.setHTML === 'function') {
    target.setHTML(html, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
    return;
  }

  const DOMPurify = await loadDOMPurify();
  el.innerHTML = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [...ALLOWED_ELEMENTS, '#text'],
    ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Converts lightweight inline Markdown (bold, italic, inline code) into HTML
 * after escaping raw HTML characters.
 */
export function inlineMarkdownToHtml(raw: string): string {
  let out = escapeHtml(raw);
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  // Citation badges like [1] or [2, 19]
  out = out.replace(
    /\[(\d+(?:\s*,\s*\d+)*)\]/g,
    '<span class="citation-ref">[$1]</span>'
  );
  return out;
}

export interface RichToken {
  kind: 'text' | 'inline-math' | 'display-math';
  value: string;
}

/**
 * Splits a string into plain/markdown text, inline math ($...$), and display math ($$...$$).
 */
export function tokenizeMath(input: string): RichToken[] {
  const tokens: RichToken[] = [];
  // Match $$...$$ first, then $...$ (avoiding escaped \$ and currency like $100)
  const regex = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\n\\])+?(?<!\s)\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('$$') && raw.endsWith('$$')) {
      tokens.push({ kind: 'display-math', value: raw.slice(2, -2).trim() });
    } else {
      const inner = raw.slice(1, -1).trim();
      // Heuristic: if it's purely a number like $50, treat as text
      if (/^\d+(?:[.,]\d+)?$/.test(inner)) {
        tokens.push({ kind: 'text', value: raw });
      } else {
        tokens.push({ kind: 'inline-math', value: inner });
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    tokens.push({ kind: 'text', value: input.slice(lastIndex) });
  }

  return tokens;
}
