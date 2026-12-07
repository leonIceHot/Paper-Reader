import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import { GlossaryItem } from '../types';
import { inlineMarkdownToHtml, safeSetHTML, tokenizeMath } from '../utils/safeHtml';
import { applyGlossaryBadges, applySearchHighlight } from '../utils/highlightDom';

interface RichAcademicTextProps {
  text: string;
  isStreaming?: boolean;
  className?: string;
  glossary?: GlossaryItem[];
  searchQuery?: string;
  onTermClick?: (item: GlossaryItem) => void;
}

function renderInlineBlock(container: HTMLElement, text: string): Promise<void>[] {
  const tasks: Promise<void>[] = [];
  const tokens = tokenizeMath(text);

  for (const token of tokens) {
    if (token.kind === 'display-math') {
      const mathBlock = document.createElement('div');
      mathBlock.className = 'math-display-block';
      try {
        katex.render(token.value, mathBlock, {
          displayMode: true,
          throwOnError: false,
          trust: false,
          strict: false,
        });
      } catch {
        mathBlock.textContent = `$$${token.value}$$`;
      }
      container.appendChild(mathBlock);
    } else if (token.kind === 'inline-math') {
      const mathSpan = document.createElement('span');
      mathSpan.className = 'math-inline';
      try {
        katex.render(token.value, mathSpan, {
          displayMode: false,
          throwOnError: false,
          trust: false,
          strict: false,
        });
      } catch {
        mathSpan.textContent = `$${token.value}$`;
      }
      container.appendChild(mathSpan);
    } else if (token.value) {
      const span = document.createElement('span');
      const html = inlineMarkdownToHtml(token.value);
      tasks.push(safeSetHTML(span, html));
      container.appendChild(span);
    }
  }

  return tasks;
}

/**
 * Renders academic Markdown + LaTeX equations safely using KaTeX (`trust: false`)
 * and native `setHTML()` (with lazy DOMPurify fallback), then decorates glossary
 * term badges and search highlights without interfering with math formulas.
 */
export const RichAcademicText: React.FC<RichAcademicTextProps> = ({
  text,
  isStreaming = false,
  className = '',
  glossary = [],
  searchQuery = '',
  onTermClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const frag = document.createDocumentFragment();
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const tasks: Promise<void>[] = [];

    let listEl: HTMLUListElement | HTMLOListElement | null = null;
    let listType: 'ul' | 'ol' | null = null;

    const flushList = () => {
      if (listEl) {
        frag.appendChild(listEl);
        listEl = null;
        listType = null;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }

      const headingMatch = line.match(/^(#{2,4})\s+(.*)$/);
      if (headingMatch) {
        flushList();
        const level = Math.min(4, Math.max(2, headingMatch[1].length));
        const h = document.createElement(`h${level}`);
        h.className = `rich-h${level}`;
        tasks.push(...renderInlineBlock(h, headingMatch[2]));
        frag.appendChild(h);
        continue;
      }

      const ulMatch = line.match(/^[-*•]\s+(.*)$/);
      if (ulMatch) {
        if (listType !== 'ul') {
          flushList();
          listEl = document.createElement('ul');
          listEl.className = 'rich-list';
          listType = 'ul';
        }
        const li = document.createElement('li');
        tasks.push(...renderInlineBlock(li, ulMatch[1]));
        listEl!.appendChild(li);
        continue;
      }

      const olMatch = line.match(/^\d+[.)]\s+(.*)$/);
      if (olMatch) {
        if (listType !== 'ol') {
          flushList();
          listEl = document.createElement('ol');
          listEl.className = 'rich-list rich-ol';
          listType = 'ol';
        }
        const li = document.createElement('li');
        tasks.push(...renderInlineBlock(li, olMatch[1]));
        listEl!.appendChild(li);
        continue;
      }

      flushList();
      const p = document.createElement('p');
      p.className = 'rich-p';
      tasks.push(...renderInlineBlock(p, line));
      frag.appendChild(p);
    }

    flushList();

    Promise.all(tasks).then(() => {
      if (cancelled || !containerRef.current) return;
      containerRef.current.replaceChildren(frag);

      if (!isStreaming && glossary.length > 0) {
        applyGlossaryBadges(containerRef.current, glossary);
      }

      if (searchQuery.trim()) {
        applySearchHighlight(containerRef.current, searchQuery);
      }

      if (isStreaming) {
        const cursor = document.createElement('span');
        cursor.className = 'stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        const lastChild = containerRef.current.lastElementChild;
        if (lastChild && (lastChild.tagName === 'P' || lastChild.tagName === 'LI')) {
          lastChild.appendChild(cursor);
        } else {
          containerRef.current.appendChild(cursor);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [text, isStreaming, glossary, searchQuery]);

  const handleInteraction = (e: React.MouseEvent | React.KeyboardEvent) => {
    if (!onTermClick) return;
    if ('key' in e && e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as HTMLElement | null;
    const badge = target?.closest<HTMLElement>('.term-badge');
    if (!badge) return;
    const termId = badge.dataset.termId;
    const found = glossary.find((g) => g.id === termId);
    if (found) {
      e.preventDefault();
      e.stopPropagation();
      onTermClick(found);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`rich-academic ${className}`}
      onClick={handleInteraction}
      onKeyDown={handleInteraction}
    />
  );
};
