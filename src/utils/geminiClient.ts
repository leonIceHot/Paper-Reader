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

export async function testGeminiConnection(params: {
  apiKey?: string;
  model: string;
  thinkingLevel?: ThinkingLevelOption;
}): Promise<{ ok: boolean; model?: string; reply?: string; error?: string }> {
  try {
    const res = await fetch('/api/test-connection', {
      method: 'POST',
      headers: buildHeaders(params.apiKey),
      body: JSON.stringify({
        model: params.model,
        thinkingLevel: params.thinkingLevel,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `連線測試失敗 (HTTP ${res.status})，請確認後端伺服器與 API Key。`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: `無法連線至本機後端伺服器（請確認已執行 npm run dev）：${err instanceof Error ? err.message : String(err)}`,
    };
  }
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
  let receivedDelta = false;
  let receivedDone = false;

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
            receivedDelta = true;
            callbacks.onDelta(parsed.delta);
          }
          if (parsed.done) {
            receivedDone = true;
            callbacks.onDone?.();
            return;
          }
        } catch {
          // Ignore incomplete JSON line
        }
      }
    }

    // Flush any trailing SSE event without double newline
    if (buffer.trim()) {
      const lines = buffer
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());
      if (lines.length > 0) {
        try {
          const parsed = JSON.parse(lines.join('\n')) as {
            delta?: string;
            done?: boolean;
            error?: string;
          };
          if (parsed.error) {
            callbacks.onError(parsed.error);
            return;
          }
          if (parsed.delta) {
            receivedDelta = true;
            callbacks.onDelta(parsed.delta);
          }
          if (parsed.done) {
            receivedDone = true;
          }
        } catch {
          // ignore
        }
      }
    }

    if (!receivedDelta && !receivedDone) {
      callbacks.onError('串流中斷且未收到模型輸出，請檢查後端伺服器（npm run dev）與 API Key。');
      return;
    }

    callbacks.onDone?.();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    callbacks.onError(err instanceof Error ? err.message : String(err));
  }
}

async function fetchSSE(
  url: string,
  init: RequestInit,
  callbacks: {
    onDelta: (chunk: string) => void;
    onDone?: () => void;
    onError: (msg: string) => void;
  }
): Promise<void> {
  try {
    const res = await fetch(url, init);
    await consumeSSE(res, callbacks);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    callbacks.onError(
      `無法連線至翻譯伺服器（請確認已執行 npm run dev）：${err instanceof Error ? err.message : String(err)}`
    );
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
  await fetchSSE(
    '/api/translate/stream',
    {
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
    },
    params
  );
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
  await fetchSSE(
    '/api/explain/stream',
    {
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
    },
    params
  );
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
  await fetchSSE(
    '/api/digest/stream',
    {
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
    },
    params
  );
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
