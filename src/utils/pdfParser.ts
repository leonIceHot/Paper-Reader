import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PaperDocument, PaperSegment } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RawTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TextLine {
  y: number;
  x: number;
  maxX: number;
  height: number;
  text: string;
}

function buildLinesFromItems(items: RawTextItem[]): TextLine[] {
  if (items.length === 0) return [];
  // Sort top-to-bottom (higher Y first in PDF coordinates), then left-to-right
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > Math.max(a.height, b.height) * 0.45) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: TextLine[] = [];
  for (const item of sorted) {
    const str = item.str;
    if (!str) continue;

    const last = lines[lines.length - 1];
    const lineTolerance = Math.max(item.height, last?.height ?? 10) * 0.45;

    if (last && Math.abs(last.y - item.y) <= lineTolerance) {
      const gap = item.x - last.maxX;
      const needsSpace =
        gap > item.height * 0.16 &&
        !last.text.endsWith(' ') &&
        !str.startsWith(' ');
      last.text += (needsSpace ? ' ' : '') + str;
      last.maxX = Math.max(last.maxX, item.x + item.width);
      last.height = Math.max(last.height, item.height);
    } else {
      lines.push({
        y: item.y,
        x: item.x,
        maxX: item.x + item.width,
        height: item.height || 10,
        text: str,
      });
    }
  }

  return lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text.length > 0);
}

function groupLinesIntoSegments(
  lines: TextLine[],
  pageNumber: number,
  medianHeight: number,
  startIndex: number
): PaperSegment[] {
  const segments: PaperSegment[] = [];
  let buffer = '';
  let bufferType: 'heading' | 'subheading' | 'paragraph' = 'paragraph';
  let prevLine: TextLine | null = null;

  const flush = () => {
    const cleaned = buffer.replace(/\s+/g, ' ').trim();
    if (cleaned.length > 1) {
      segments.push({
        id: `seg-p${pageNumber}-${startIndex + segments.length}`,
        page: pageNumber,
        index: startIndex + segments.length,
        type: bufferType,
        text: cleaned,
      });
    }
    buffer = '';
    bufferType = 'paragraph';
  };

  for (const line of lines) {
    // Skip lone page numbers at very top/bottom
    if (/^\d{1,3}$/.test(line.text)) continue;

    const isNumberedSubheading =
      /^\d+\.\d+(?:\.\d+)*\.?\s+[A-Z]/.test(line.text) && line.text.length < 110;
    const isMajorHeading =
      (line.height >= medianHeight * 1.18 && line.text.length < 140 && !isNumberedSubheading) ||
      (/^(?:abstract|introduction|related work|background|method|methodology|methods|approach|experiments?|results?|discussion|conclusion|conclusions|references|acknowledg(?:e)?ments?|appendix|\d+\.?\s+[A-Z])/i.test(
        line.text
      ) &&
        line.text.length < 110 &&
        !isNumberedSubheading);

    const isLikelyHeading = isMajorHeading || isNumberedSubheading;

    const verticalGap = prevLine ? prevLine.y - line.y : 0;
    const isParagraphBreak =
      prevLine !== null &&
      (verticalGap > Math.max(prevLine.height, medianHeight) * 1.55 ||
        isLikelyHeading ||
        bufferType === 'heading' ||
        bufferType === 'subheading');

    if (isParagraphBreak && buffer) {
      flush();
    }

    if (!buffer) {
      bufferType = isNumberedSubheading
        ? 'subheading'
        : isMajorHeading
          ? 'heading'
          : 'paragraph';
      buffer = line.text;
    } else {
      // Rejoin hyphenated words broken across lines
      if (buffer.endsWith('-') && /^[a-z]/.test(line.text)) {
        buffer = buffer.slice(0, -1) + line.text;
      } else {
        buffer += ' ' + line.text;
      }
    }

    // Also flush if paragraph gets very long and ends cleanly with sentence punctuation
    if (bufferType === 'paragraph' && buffer.length > 900 && /[.!?。]$/.test(buffer)) {
      flush();
    }

    prevLine = line;
  }

  flush();
  return segments;
}

/**
 * Parses an academic PDF into page-indexed structured segments,
 * automatically detecting single-column vs two-column academic layouts.
 */
export async function parsePdfToDocument(
  arrayBuffer: ArrayBuffer,
  meta: {
    title?: string;
    authors?: string;
    source: 'pdf' | 'arxiv';
    arxivId?: string;
  }
): Promise<PaperDocument> {
  // Clone ArrayBuffer so PDF.js worker transfer doesn't detach the copy kept for canvas rendering
  const bytesForParser = arrayBuffer.slice(0);
  const bytesForViewer = arrayBuffer.slice(0);

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytesForParser) });
  const pdf = await loadingTask.promise;

  let detectedTitle = meta.title?.trim() || '';
  const allSegments: PaperSegment[] = [];
  let runningIndex = 0;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const rawItems: RawTextItem[] = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const tx = item.transform;
      const height = Math.hypot(tx[2], tx[3]) || Math.abs(tx[0]) || 10;
      rawItems.push({
        str: item.str,
        x: tx[4],
        y: tx[5],
        width: item.width || 0,
        height,
      });
    }

    if (rawItems.length === 0) continue;

    // Median font height for heading detection
    const heights = rawItems.map((i) => i.height).sort((a, b) => a - b);
    const medianHeight = heights[Math.floor(heights.length / 2)] || 10;

    // Detect title on page 1 if not provided
    if (pageNum === 1 && !detectedTitle) {
      const maxH = Math.max(...heights);
      const titleItems = rawItems.filter((i) => i.height >= maxH * 0.88 && i.y > viewport.height * 0.65);
      const titleLines = buildLinesFromItems(titleItems);
      if (titleLines.length > 0) {
        detectedTitle = titleLines.map((l) => l.text).join(' ').slice(0, 180);
      }
    }

    // Two-column detection: check if items cleanly cluster left vs right of page midpoint
    const midX = viewport.width / 2;
    const gutterMargin = viewport.width * 0.03;
    let leftCount = 0;
    let rightCount = 0;
    let crossingCount = 0;

    for (const item of rawItems) {
      const startX = item.x;
      const endX = item.x + item.width;
      if (endX < midX + gutterMargin) {
        leftCount++;
      } else if (startX > midX - gutterMargin) {
        rightCount++;
      } else {
        crossingCount++;
      }
    }

    const isTwoColumn =
      leftCount > 15 &&
      rightCount > 15 &&
      crossingCount / rawItems.length < 0.16;

    let pageLines: TextLine[];
    if (isTwoColumn) {
      // Split header (top spanning region), left column, right column
      const crossingItems = rawItems.filter(
        (i) => i.x < midX - gutterMargin && i.x + i.width > midX + gutterMargin
      );
      const headerMinY =
        pageNum === 1 && crossingItems.length > 0
          ? Math.min(...crossingItems.map((i) => i.y)) - 4
          : viewport.height + 10;

      const topItems = rawItems.filter((i) => i.y >= headerMinY);
      const bodyItems = rawItems.filter((i) => i.y < headerMinY);
      const leftItems = bodyItems.filter((i) => i.x + i.width * 0.5 < midX);
      const rightItems = bodyItems.filter((i) => i.x + i.width * 0.5 >= midX);

      pageLines = [
        ...buildLinesFromItems(topItems),
        ...buildLinesFromItems(leftItems),
        ...buildLinesFromItems(rightItems),
      ];
    } else {
      pageLines = buildLinesFromItems(rawItems);
    }

    const pageSegments = groupLinesIntoSegments(
      pageLines,
      pageNum,
      medianHeight,
      runningIndex
    );
    runningIndex += pageSegments.length;
    allSegments.push(...pageSegments);
  }

  const fingerprint = `${meta.source}-${(detectedTitle || 'paper').slice(0, 32)}-${pdf.numPages}-${allSegments.length}`;

  return {
    id: fingerprint.replace(/[^a-zA-Z0-9_-]/g, '_'),
    title: detectedTitle || '未命名學術論文',
    authors: meta.authors,
    source: meta.source,
    arxivId: meta.arxivId,
    totalPages: pdf.numPages,
    segments: allSegments,
    pdfBytes: bytesForViewer,
  };
}
