import { generateText } from './llm.js';

export class SlidingWindowRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const recent = (this.timestamps.get(key) ?? []).filter((t) => t > cutoff);

    if (recent.length >= this.maxRequests) {
      this.timestamps.set(key, recent);
      return false;
    }

    recent.push(now);
    this.timestamps.set(key, recent);
    return true;
  }
}

const BLOCKED_TERMS = new Set([
  'fuck',
  'fucking',
  'fucker',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'whore',
  'slut',
  'chutiya',
  'chutiye',
  'madarchod',
  'bhenchod',
  'bhosdike',
  'bsdk',
  'harami',
  'kamina',
  'kamine',
  'gandu',
  'gaandu',
  'randi',
  'lodu',
  'lauda',
  'mc',
  'bc',
]);

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/(.)\1{2,}/g, '$1$1');
}

export function containsAbusiveLanguage(text: string): boolean {
  const normalized = normalizeText(text);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return tokens.some((token) => BLOCKED_TERMS.has(token));
}

export async function moderateMessage(
  text: string,
): Promise<{ allowed: boolean; reason?: string }> {
  if (containsAbusiveLanguage(text)) {
    return { allowed: false, reason: 'local_filter' };
  }

  const hasLlm =
    Boolean(process.env.GEMINI_API_KEY?.trim()) ||
    Boolean(process.env.GROQ_API_KEY?.trim());

  if (!hasLlm) {
    return { allowed: true };
  }

  const verdict = await generateText({
    systemPrompt:
      'You are a strict chat moderator for a live cricket match. Classify the user message as SAFE or UNSAFE (profanity, slurs, harassment, hate speech, or abuse in English or Hinglish). Reply with a single word: SAFE or UNSAFE.',
    userPrompt: text,
    timeoutMs: 2000,
    temperature: 0,
  });

  if (verdict && verdict.toUpperCase().startsWith('UNSAFE')) {
    return { allowed: false, reason: 'llm_moderation' };
  }

  return { allowed: true };
}
