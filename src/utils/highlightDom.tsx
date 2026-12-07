import React from 'react';
import { GlossaryItem } from '../types';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiWord(str: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9\s\-+/.]*[a-zA-Z0-9]$/.test(str) || /^[a-zA-Z0-9]$/.test(str);
}

/**
 * Decorates plain text nodes inside `root` with clickable `.term-badge` spans
 * for any glossary terms, skipping KaTeX math and existing badges.
 */
export function applyGlossaryBadges(root: HTMLElement, glossary: GlossaryItem[]): void {
  if (!glossary.length) return;

  const aliasMap = new Map<string, GlossaryItem>();
  const candidates: string[] = [];

  for (const item of glossary) {
    const rawTerm = item.term.trim();
    if (rawTerm.length >= 2) {
      const key = rawTerm.toLowerCase();
      if (!aliasMap.has(key)) {
        aliasMap.set(key, item);
        candidates.push(rawTerm);
      }
    }
    const rawZh = item.translation.trim();
    if (rawZh.length >= 2 && rawZh.toLowerCase() !== rawTerm.toLowerCase()) {
      const key = rawZh.toLowerCase();
      if (!aliasMap.has(key)) {
        aliasMap.set(key, item);
        candidates.push(rawZh);
      }
    }
  }

  if (candidates.length === 0) return;

  candidates.sort((a, b) => b.length - a.length);

  const patternParts = candidates.map((c) => {
    const escaped = escapeRegExp(c);
    return isAsciiWord(c) ? `\\b${escaped}\\b` : escaped;
  });

  const regex = new RegExp(`(${patternParts.join('|')})`, 'gi');

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest('.katex, .math-inline, .math-display-block, .term-badge, code, pre, script, style')
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (regex.test(current.nodeValue || '')) {
      textNodes.push(current as Text);
    }
    regex.lastIndex = 0;
  }

  for (const node of textNodes) {
    const text = node.nodeValue || '';
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      }
      const matchedText = match[0];
      const item = aliasMap.get(matchedText.toLowerCase());
      if (item) {
        const badge = document.createElement('span');
        badge.className = 'term-badge';
        badge.setAttribute('role', 'button');
        badge.setAttribute('tabindex', '0');
        badge.dataset.termId = item.id;
        badge.title = `${item.term} — ${item.translation}`;
        badge.textContent = matchedText;
        frag.appendChild(badge);
      } else {
        frag.appendChild(document.createTextNode(matchedText));
      }
      lastIdx = regex.lastIndex;
    }

    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    node.parentNode?.replaceChild(frag, node);
  }
}

/**
 * Wraps search keyword occurrences in `<mark class="search-hit">` safely inside `root`.
 */
export function applySearchHighlight(root: HTMLElement, query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;

  const regex = new RegExp(escapeRegExp(trimmed), 'gi');

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.katex, mark, script, style')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (regex.test(current.nodeValue || '')) {
      textNodes.push(current as Text);
    }
    regex.lastIndex = 0;
  }

  for (const node of textNodes) {
    const text = node.nodeValue || '';
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      }
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = match[0];
      frag.appendChild(mark);
      lastIdx = regex.lastIndex;
    }

    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    node.parentNode?.replaceChild(frag, node);
  }
}

/**
 * Pure React component for highlighting search hits in plain text (titles, headings, glossary cards).
 */
export const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const trimmed = query.trim();
  if (!trimmed) return <>{text}</>;

  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return <>{text}</>;

  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className="search-hit">
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
};
