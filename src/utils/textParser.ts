import { PaperDocument, PaperSegment } from '../types';

/**
 * Parses pasted Markdown / LaTeX / plain text paper content into structured segments.
 */
export function parseTextToDocument(rawText: string, customTitle?: string): PaperDocument {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  let title = customTitle?.trim() || '';
  const segments: PaperSegment[] = [];

  blocks.forEach((block, idx) => {
    const headingMatch = block.match(/^(#{1,4})\s+(.+)$/);
    const cleanHeading = block.replace(/^#{1,4}\s+/, '').trim();
    const isMarkdownHeading = Boolean(headingMatch);
    const markdownLevel = headingMatch ? headingMatch[1].length : 0;
    const isNumberedSubheading =
      !block.includes('\n') &&
      block.length < 100 &&
      /^\d+\.\d+(?:\.\d+)*\.?\s+[A-Z]/.test(cleanHeading);
    const isShortSectionTitle =
      !block.includes('\n') &&
      block.length < 100 &&
      /^(?:abstract|introduction|related work|method|methodology|methods|experiments?|results?|discussion|conclusion|conclusions|references|\d+\.?\s+[A-Z])/i.test(
        cleanHeading
      );

    if (idx === 0 && !title && (isMarkdownHeading || block.length < 130)) {
      title = cleanHeading;
      return;
    }

    const segType: PaperSegment['type'] =
      markdownLevel >= 3 || isNumberedSubheading
        ? 'subheading'
        : isMarkdownHeading || isShortSectionTitle
          ? 'heading'
          : 'paragraph';

    const page = Math.floor(segments.length / 6) + 1;
    segments.push({
      id: `seg-txt-${segments.length}`,
      page,
      index: segments.length,
      type: segType,
      text: isMarkdownHeading ? cleanHeading : block.replace(/\n+/g, ' '),
    });
  });

  if (segments.length === 0 && normalized) {
    segments.push({
      id: 'seg-txt-0',
      page: 1,
      index: 0,
      type: 'paragraph',
      text: normalized,
    });
  }

  const totalPages = Math.max(1, ...segments.map((s) => s.page));
  const hash = normalized.slice(0, 48).replace(/[^a-zA-Z0-9]/g, '') + '_' + normalized.length;

  return {
    id: `text-${hash}`,
    title: title || '自訂貼上論文',
    source: 'text',
    totalPages,
    segments,
  };
}
