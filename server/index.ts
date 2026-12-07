import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildDigestSystemPrompt,
  buildExplainSystemPrompt,
  buildTranslationSystemPrompt,
  GlossaryItem,
  TranslationStyle,
} from './prompts.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-4-neon';

type ThinkingLevelInput = 'minimal' | 'low' | 'medium' | 'high';

const THINKING_LEVEL_MAP: Record<ThinkingLevelInput, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

function isGemini4Model(model: string): boolean {
  return /^gemini-4/i.test(model.trim());
}

/**
 * Builds model-appropriate generation config:
 * - Gemini 4 models use `thinkingConfig.thinkingLevel` and omit `temperature`
 *   (temperature is ignored or rejected on Gemini 4 endpoints).
 * - Earlier models (e.g. Gemini 2.5) continue using `temperature`.
 */
function buildModelConfig(
  model: string,
  options: {
    systemInstruction?: string;
    thinkingLevel?: ThinkingLevelInput;
    defaultThinkingLevel: ThinkingLevelInput;
    legacyTemperature: number;
    responseMimeType?: string;
    responseSchema?: unknown;
  }
) {
  const base: Record<string, unknown> = {};
  if (options.systemInstruction) {
    base.systemInstruction = options.systemInstruction;
  }
  if (options.responseMimeType) {
    base.responseMimeType = options.responseMimeType;
  }
  if (options.responseSchema) {
    base.responseSchema = options.responseSchema;
  }

  if (isGemini4Model(model)) {
    const levelKey = options.thinkingLevel ?? options.defaultThinkingLevel;
    base.thinkingConfig = {
      thinkingLevel: THINKING_LEVEL_MAP[levelKey] ?? ThinkingLevel.LOW,
    };
  } else {
    base.temperature = options.legacyTemperature;
  }

  return base;
}

app.use(cors());
app.use(express.json({ limit: '15mb' }));

function resolveApiKey(req: Request): string | null {
  const headerKey = req.header('x-gemini-api-key')?.trim();
  const envKey = process.env.GEMINI_API_KEY?.trim();
  return headerKey || envKey || null;
}

function getClient(req: Request, res: Response): GoogleGenAI | null {
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    res.status(401).json({
      error:
        '尚未設定 Gemini API Key。請點擊右上角「設定」輸入您的 API Key，或在專案目錄建立 .env 檔設定 GEMINI_API_KEY。',
    });
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function initSSE(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function sendSSE(res: Response, payload: Record<string, unknown>) {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

function trackClientDisconnect(res: Response): () => boolean {
  let aborted = false;
  res.on('close', () => {
    // In Node 16+/Express 5, req 'close' fires as soon as the POST body is read.
    // Only res 'close' before res.writableEnded means the client actually disconnected.
    if (!res.writableEnded) {
      aborted = true;
    }
  });
  return () => aborted;
}

async function generateStreamWithFallback(
  ai: GoogleGenAI,
  model: string,
  contents: string,
  config: Record<string, unknown>
) {
  try {
    return await ai.models.generateContentStream({ model, contents, config });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (config.thinkingConfig && /thinking|INVALID_ARGUMENT/i.test(msg)) {
      const { thinkingConfig: _omit, ...fallbackConfig } = config;
      return await ai.models.generateContentStream({ model, contents, config: fallbackConfig });
    }
    throw err;
  }
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('API key not valid')) {
    return 'Gemini API Key 無效，請檢查設定中的 API Key 是否正確。';
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('quota')) {
    return '已達 Gemini API 速率或配額上限（429），請稍候重試或切換至 gemini-4-neon / gemini-4-hydrogen。';
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return '指定的 Gemini 模型名稱不存在或無權限存取，請在設定中更換模型（例如 gemini-4-neon、gemini-4-hydrogen 或 gemini-4-carbon）。';
  }
  return raw || '呼叫 Gemini API 時發生未知錯誤。';
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    hasServerApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    defaultModel: DEFAULT_MODEL,
  });
});

app.post('/api/test-connection', async (req: Request, res: Response) => {
  const ai = getClient(req, res);
  if (!ai) return;

  const { model = DEFAULT_MODEL, thinkingLevel } = req.body as {
    model?: string;
    thinkingLevel?: ThinkingLevelInput;
  };
  const targetModel = model || DEFAULT_MODEL;
  const config = buildModelConfig(targetModel, {
    thinkingLevel,
    defaultThinkingLevel: 'low',
    legacyTemperature: 0,
  });

  try {
    let response;
    try {
      response = await ai.models.generateContent({
        model: targetModel,
        contents: 'Reply with OK only.',
        config,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (config.thinkingConfig && /thinking|INVALID_ARGUMENT/i.test(msg)) {
        const { thinkingConfig: _omit, ...fallbackConfig } = config;
        response = await ai.models.generateContent({
          model: targetModel,
          contents: 'Reply with OK only.',
          config: fallbackConfig,
        });
      } else {
        throw err;
      }
    }
    res.json({ ok: true, model: targetModel, reply: (response.text || 'OK').trim().slice(0, 60) });
  } catch (err) {
    console.error('[Gemini test-connection error]', err);
    res.status(500).json({ ok: false, error: formatGeminiError(err) });
  }
});

app.post('/api/translate/stream', async (req: Request, res: Response) => {
  const ai = getClient(req, res);
  if (!ai) return;

  const {
    text,
    context = '',
    targetLanguage = '繁體中文（台灣學術用語）',
    style = 'academic',
    glossary = [],
    model = DEFAULT_MODEL,
    thinkingLevel,
    sectionType = 'paragraph',
  } = req.body as {
    text?: string;
    context?: string;
    targetLanguage?: string;
    style?: TranslationStyle;
    glossary?: GlossaryItem[];
    model?: string;
    thinkingLevel?: ThinkingLevelInput;
    sectionType?: string;
  };

  if (!text?.trim()) {
    res.status(400).json({ error: '缺少待翻譯的文字內容。' });
    return;
  }

  initSSE(res);
  const isAborted = trackClientDisconnect(res);

  try {
    const systemInstruction = buildTranslationSystemPrompt({
      targetLanguage,
      style,
      glossary,
      sectionType,
    });

    const userPrompt = context?.trim()
      ? `【前文語境參考（無須翻譯，僅供名詞與指代對齊）】\n${context.slice(-600)}\n\n【請翻譯以下論文段落】\n${text}`
      : text;

    const targetModel = model || DEFAULT_MODEL;
    const stream = await generateStreamWithFallback(
      ai,
      targetModel,
      userPrompt,
      buildModelConfig(targetModel, {
        systemInstruction,
        thinkingLevel,
        defaultThinkingLevel: 'low',
        legacyTemperature: style === 'academic' ? 0.15 : 0.3,
      })
    );

    for await (const chunk of stream) {
      if (isAborted()) break;
      const delta = chunk.text ?? '';
      if (delta) {
        sendSSE(res, { delta });
      }
    }

    if (!isAborted()) {
      sendSSE(res, { done: true });
    }
  } catch (err) {
    console.error('[Gemini translate error]', err);
    if (!isAborted()) {
      sendSSE(res, { error: formatGeminiError(err) });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/explain/stream', async (req: Request, res: Response) => {
  const ai = getClient(req, res);
  if (!ai) return;

  const {
    selection,
    paragraphContext = '',
    paperTitle = '',
    question = '',
    targetLanguage = '繁體中文（台灣學術用語）',
    model = DEFAULT_MODEL,
    thinkingLevel,
  } = req.body as {
    selection?: string;
    paragraphContext?: string;
    paperTitle?: string;
    question?: string;
    targetLanguage?: string;
    model?: string;
    thinkingLevel?: ThinkingLevelInput;
  };

  if (!selection?.trim() && !question?.trim()) {
    res.status(400).json({ error: '請選取論文片段或輸入問題。' });
    return;
  }

  initSSE(res);
  const isAborted = trackClientDisconnect(res);

  try {
    const userPrompt = [
      paperTitle ? `【論文標題】${paperTitle}` : '',
      paragraphContext ? `【所在段落上下文】\n${paragraphContext}` : '',
      selection ? `【使用者反白選取的片段】\n${selection}` : '',
      question
        ? `【使用者提問】\n${question}`
        : '【任務】請深入淺出地解析上述反白片段的核心概念、技術意義，以及若包含公式或術語請逐項說明。',
    ]
      .filter(Boolean)
      .join('\n\n');

    const targetModel = model || DEFAULT_MODEL;
    const stream = await generateStreamWithFallback(
      ai,
      targetModel,
      userPrompt,
      buildModelConfig(targetModel, {
        systemInstruction: buildExplainSystemPrompt(targetLanguage),
        thinkingLevel,
        defaultThinkingLevel: 'medium',
        legacyTemperature: 0.35,
      })
    );

    for await (const chunk of stream) {
      if (isAborted()) break;
      const delta = chunk.text ?? '';
      if (delta) {
        sendSSE(res, { delta });
      }
    }

    if (!isAborted()) {
      sendSSE(res, { done: true });
    }
  } catch (err) {
    console.error('[Gemini explain error]', err);
    if (!isAborted()) {
      sendSSE(res, { error: formatGeminiError(err) });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/digest/stream', async (req: Request, res: Response) => {
  const ai = getClient(req, res);
  if (!ai) return;

  const {
    title = '',
    fullText = '',
    targetLanguage = '繁體中文（台灣學術用語）',
    model = DEFAULT_MODEL,
    thinkingLevel,
  } = req.body as {
    title?: string;
    fullText?: string;
    targetLanguage?: string;
    model?: string;
    thinkingLevel?: ThinkingLevelInput;
  };

  if (!fullText.trim()) {
    res.status(400).json({ error: '論文內容為空，無法生成摘要。' });
    return;
  }

  initSSE(res);
  const isAborted = trackClientDisconnect(res);

  try {
    const targetModel = model || DEFAULT_MODEL;
    // Gemini 4 supports 1M unified context; cap at 180k chars for fast streaming
    const truncated = fullText.slice(0, 180_000);
    const stream = await generateStreamWithFallback(
      ai,
      targetModel,
      `論文標題：${title || '未命名論文'}\n\n論文全文內容：\n${truncated}`,
      buildModelConfig(targetModel, {
        systemInstruction: buildDigestSystemPrompt(targetLanguage),
        thinkingLevel,
        defaultThinkingLevel: 'medium',
        legacyTemperature: 0.3,
      })
    );

    for await (const chunk of stream) {
      if (isAborted()) break;
      const delta = chunk.text ?? '';
      if (delta) {
        sendSSE(res, { delta });
      }
    }

    if (!isAborted()) {
      sendSSE(res, { done: true });
    }
  } catch (err) {
    console.error('[Gemini digest error]', err);
    if (!isAborted()) {
      sendSSE(res, { error: formatGeminiError(err) });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/glossary/extract', async (req: Request, res: Response) => {
  const ai = getClient(req, res);
  if (!ai) return;

  const {
    title = '',
    sampleText = '',
    targetLanguage = '繁體中文（台灣學術用語）',
    model = DEFAULT_MODEL,
    thinkingLevel,
  } = req.body as {
    title?: string;
    sampleText?: string;
    targetLanguage?: string;
    model?: string;
    thinkingLevel?: ThinkingLevelInput;
  };

  if (!sampleText.trim()) {
    res.status(400).json({ error: '缺少論文文本以萃取術語表。' });
    return;
  }

  try {
    const targetModel = model || DEFAULT_MODEL;
    const response = await ai.models.generateContent({
      model: targetModel,
      contents: `請從以下學術論文內容中，萃取出 8 到 14 個最關鍵、在翻譯時需要維持全篇一致的專業術語或縮寫，並提供英文全名、準確的「${targetLanguage}」譯名與 1～2 句精準的學術解釋。\n\n論文標題：${title}\n\n內容：\n${sampleText.slice(0, 45_000)}`,
      config: buildModelConfig(targetModel, {
        thinkingLevel,
        defaultThinkingLevel: 'low',
        legacyTemperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              term: { type: Type.STRING, description: 'Short key term or abbreviation as it appears in the paper (e.g. AS-OCT, CXL, Self-Attention)' },
              fullEn: { type: Type.STRING, description: 'Full English name of the term' },
              translation: { type: Type.STRING, description: 'Consistent target language translation' },
              note: { type: Type.STRING, description: 'Clear 1-2 sentence explanation in target language' },
            },
            required: ['term', 'fullEn', 'translation', 'note'],
          },
        },
      }),
    });

    const parsed = JSON.parse(response.text || '[]') as GlossaryItem[];
    res.json({ glossary: parsed });
  } catch (err) {
    console.error('[Gemini glossary error]', err);
    res.status(500).json({ error: formatGeminiError(err) });
  }
});

function extractArxivId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  // Match full arXiv URLs: abs/, pdf/, html/
  const urlMatch = trimmed.match(/arxiv\.org\/(?:abs|pdf|html)\/([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(v\d+)?/i);
  if (urlMatch) {
    return `${urlMatch[1]}${urlMatch[2] ?? ''}`;
  }
  // Match raw ID like 1706.03762 or 2303.08774v2 or hep-th/9901001
  const idMatch = trimmed.match(/^(?:arXiv:)?([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(v\d+)?$/i);
  if (idMatch) {
    return `${idMatch[1]}${idMatch[2] ?? ''}`;
  }
  return null;
}

app.post('/api/fetch-arxiv', async (req: Request, res: Response) => {
  const { query } = req.body as { query?: string };
  if (!query?.trim()) {
    res.status(400).json({ error: '請輸入 arXiv 論文連結或編號（例如 1706.03762）。' });
    return;
  }

  const arxivId = extractArxivId(query);
  if (!arxivId) {
    res.status(400).json({
      error: '無法辨識 arXiv 編號。請輸入類似 1706.03762 或 https://arxiv.org/abs/1706.03762 的格式。',
    });
    return;
  }

  try {
    // Fetch metadata (best effort)
    let title = `arXiv:${arxivId}`;
    let authors = '';
    try {
      const metaRes = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`, {
        headers: { 'User-Agent': 'GeminiPaperReader/1.0' },
      });
      if (metaRes.ok) {
        const xml = await metaRes.text();
        const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
        if (entryMatch) {
          const titleMatch = entryMatch[1].match(/<title>([\s\S]*?)<\/title>/);
          if (titleMatch) {
            title = titleMatch[1].replace(/\s+/g, ' ').trim();
          }
          const authorMatches = [...entryMatch[1].matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) =>
            m[1].trim()
          );
          if (authorMatches.length > 0) {
            authors = authorMatches.slice(0, 6).join(', ') + (authorMatches.length > 6 ? ' et al.' : '');
          }
        }
      }
    } catch {
      // Ignore metadata failures and still fetch PDF
    }

    const pdfUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;
    const pdfRes = await fetch(pdfUrl, {
      headers: { 'User-Agent': 'GeminiPaperReader/1.0' },
      redirect: 'follow',
    });

    if (!pdfRes.ok) {
      res.status(pdfRes.status).json({ error: `無法從 arXiv 下載 PDF（HTTP ${pdfRes.status}）。` });
      return;
    }

    const arrayBuffer = await pdfRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Paper-Title', encodeURIComponent(title));
    res.setHeader('X-Paper-Authors', encodeURIComponent(authors));
    res.setHeader('X-Arxiv-Id', arxivId);
    res.setHeader('Access-Control-Expose-Headers', 'X-Paper-Title, X-Paper-Authors, X-Arxiv-Id');
    res.send(buffer);
  } catch (err) {
    res.status(502).json({
      error: `抓取 arXiv 論文失敗：${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

// Serve built frontend in production mode (cross-platform: --prod or NODE_ENV=production)
if (process.env.NODE_ENV === 'production' || process.argv.includes('--prod')) {
  const distDir = path.resolve(__dirname, '..', 'dist');
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[Gemini Paper Reader API] listening on http://127.0.0.1:${PORT}`);
});
