export interface LlmRequest {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  temperature?: number;
}

const QUOTA_PAUSE_MS = 10 * 60 * 1000;
const pausedUntil: Record<'gemini' | 'groq', number> = {
  gemini: 0,
  groq: 0,
};

export function resetLlmCooldowns(): void {
  pausedUntil.gemini = 0;
  pausedUntil.groq = 0;
}

function isQuotaStatus(status: number): boolean {
  return status === 429 || status === 402;
}

function handleFailure(
  provider: 'gemini' | 'groq',
  model: string,
  status: number | string,
  now = Date.now(),
): void {
  if (typeof status === 'number' && isQuotaStatus(status)) {
    pausedUntil[provider] = now + QUOTA_PAUSE_MS;
    console.error(`LLM ${provider} (${model}) quota hit (status ${status}); pausing for 10m.`);
    return;
  }
  console.error(`LLM ${provider} (${model}) failed: ${status}`);
}

async function callGemini(req: LlmRequest, now = Date.now()): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || now < pausedUntil.gemini) return null;

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(req.timeoutMs ?? 2500),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
        generationConfig: { temperature: req.temperature ?? 0 },
      }),
    });

    if (!res.ok) {
      handleFailure('gemini', model, res.status, now);
      return null;
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch (err) {
    handleFailure('gemini', model, err instanceof Error ? err.message : 'network error', now);
    return null;
  }
}

async function callGroq(req: LlmRequest, now = Date.now()): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey || now < pausedUntil.groq) return null;

  const model = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b';

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(req.timeoutMs ?? 2500),
      body: JSON.stringify({
        model,
        temperature: req.temperature ?? 0,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      handleFailure('groq', model, res.status, now);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) {
    handleFailure('groq', model, err instanceof Error ? err.message : 'network error', now);
    return null;
  }
}

export async function generateText(req: LlmRequest): Promise<string | null> {
  const now = Date.now();
  const geminiResult = await callGemini(req, now);
  if (geminiResult !== null) return geminiResult;
  return callGroq(req, now);
}
