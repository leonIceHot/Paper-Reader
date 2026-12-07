import { GlossaryItem, HealthStatus, ThinkingLevelOption, TranslationStyle } from '../types';

function buildHeaders(apiKey?: string): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = apiKey.trim();
  }
  return headers;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error(`API server unavailable (${res.status})`);
  }
  return res.json();
}

async function consumeSSE(
  res: Response,
  callbacks: {
    onDelta: (chunk: string) => void;
    onDone?: () => void;
    onError: (msg: string) => void;
  }
): Promise<void> {
  if (!res.ok) {
    let msg = `請求失敗 (HTTP ${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore json parse error
    }
    callbacks.onError(msg);
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    callbacks.onError('瀏覽器不支援串流讀取。');
    return;
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const rawEvent of events) {
        const lines = rawEvent
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());

        if (lines.length === 0) continue;
        const jsonStr = lines.join('\n');

        try {
          const parsed = JSON.parse(jsonStr) as {
            delta?: string;
            done?: boolean;
            error?: string;
          };
          if (parsed.error) {
            callbacks.onError(parsed.error);
            return;
          }
          if (parsed.delta) {
            callbacks.onDelta(parsed.delta);
          }
          if (parsed.done) {
            callbacks.onDone?.();
            return;
          }
        } catch {
          // Ignore incomplete JSON line
        }
      }
    }
    callbacks.onDone?.();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    callbacks.onError(err instanceof Error ? err.message : String(err));
  }
}

export async function streamTranslate(params: {
  text: string;
  context?: string;
  targetLanguage: string;
  style: TranslationStyle;
  glossary: GlossaryItem[];
  model: string;
  thinkingLevel?: ThinkingLevelOption;
  sectionType?: string;
  apiKey?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
  onDone?: () => void;
  onError: (msg: string) => void;
}): Promise<void> {
  const res = await fetch('/api/translate/stream', {
    method: 'POST',
    headers: buildHeaders(params.apiKey),
    signal: params.signal,
    body: JSON.stringify({
      text: params.text,
      context: params.context,
      targetLanguage: params.targetLanguage,
      style: params.style,
      glossary: params.glossary.map(({ term, translation, note }) => ({
        term,
        translation,
        note,
      })),
      model: params.model,
      thinkingLevel: params.thinkingLevel,
      sectionType: params.sectionType,
    }),
  });
  await consumeSSE(res, params);
}

export async function streamExplain(params: {
  selection: string;
  paragraphContext?: string;
  paperTitle?: string;
  question?: string;
  targetLanguage: string;
  model: string;
  thinkingLevel?: ThinkingLevelOption;
  apiKey?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
  onDone?: () => void;
  onError: (msg: string) => void;
}): Promise<void> {
  const res = await fetch('/api/explain/stream', {
    method: 'POST',
    headers: buildHeaders(params.apiKey),
    signal: params.signal,
    body: JSON.stringify({
      selection: params.selection,
      paragraphContext: params.paragraphContext,
      paperTitle: params.paperTitle,
      question: params.question,
      targetLanguage: params.targetLanguage,
      model: params.model,
      thinkingLevel: params.thinkingLevel,
    }),
  });
  await consumeSSE(res, params);
}

export async function streamDigest(params: {
  title: string;
  fullText: string;
  targetLanguage: string;
  model: string;
  thinkingLevel?: ThinkingLevelOption;
  apiKey?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
  onDone?: () => void;
  onError: (msg: string) => void;
}): Promise<void> {
  const res = await fetch('/api/digest/stream', {
    method: 'POST',
    headers: buildHeaders(params.apiKey),
    signal: params.signal,
    body: JSON.stringify({
      title: params.title,
      fullText: params.fullText,
      targetLanguage: params.targetLanguage,
      model: params.model,
      thinkingLevel: params.thinkingLevel,
    }),
  });
  await consumeSSE(res, params);
}

export async function extractGlossary(params: {
  title: string;
  sampleText: string;
  targetLanguage: string;
  model: string;
  thinkingLevel?: ThinkingLevelOption;
  apiKey?: string;
}): Promise<GlossaryItem[]> {
  const res = await fetch('/api/glossary/extract', {
    method: 'POST',
    headers: buildHeaders(params.apiKey),
    body: JSON.stringify({
      title: params.title,
      sampleText: params.sampleText,
      targetLanguage: params.targetLanguage,
      model: params.model,
      thinkingLevel: params.thinkingLevel,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `萃取術語表失敗 (HTTP ${res.status})`);
  }
  return (data.glossary || []).map(
    (item: { term: string; fullEn?: string; translation: string; note?: string }, i: number) => ({
      id: `gloss-${Date.now()}-${i}`,
      term: item.term,
      fullEn: item.fullEn || item.term,
      translation: item.translation,
      note: item.note,
    })
  );
}

export async function fetchArxivPdf(query: string): Promise<{
  buffer: ArrayBuffer;
  title: string;
  authors: string;
  arxivId: string;
}> {
  const res = await fetch('/api/fetch-arxiv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });

  if (!res.ok) {
    let msg = `抓取 arXiv 失敗 (HTTP ${res.status})`;
    try {
      const err = await res.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const titleHeader = res.headers.get('X-Paper-Title');
  const authorsHeader = res.headers.get('X-Paper-Authors');
  const arxivId = res.headers.get('X-Arxiv-Id') || query.trim();
  const buffer = await res.arrayBuffer();

  return {
    buffer,
    title: titleHeader ? decodeURIComponent(titleHeader) : `arXiv:${arxivId}`,
    authors: authorsHeader ? decodeURIComponent(authorsHeader) : '',
    arxivId,
  };
}
