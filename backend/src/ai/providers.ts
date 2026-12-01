import { z } from 'zod';
import type { Passage } from './knowledge.js';

export interface LLMProvider {
  readonly name: 'mock' | 'openai' | 'gemini';
  answer(context: { topic: string; passages: Passage[] }, signal: AbortSignal): Promise<{
    output: unknown;
    inputTokens?: number;
    outputTokens?: number;
  }>;
}

export function passageResponse(passage: Passage) {
  return {
    urgency: 'INFORMATION', answer: passage.text, citations: [passage.citation],
    refused: false, suggestedAction: 'VIEW_SOURCE',
  } as const;
}

export function createMockProvider(): LLMProvider {
  return {
    name: 'mock',
    async answer({ passages }) {
      return { output: passageResponse(passages[0]), inputTokens: 0, outputTokens: 0 };
    },
  };
}

const envelope = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().max(8192) }) })).min(1),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative() }).optional(),
});

async function readBoundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Assistant provider response unavailable.');
  const decoder = new TextDecoder();
  let length = 0;
  let output = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 32_768) throw new Error('Assistant provider response too large.');
      output += decoder.decode(value, { stream: true });
    }
    return JSON.parse(output + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export function createProvider(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch): LLMProvider {
  const kind = env.ASSISTANT_PROVIDER || 'mock';
  if (kind === 'mock') return createMockProvider();
  if (kind !== 'openai' && kind !== 'gemini') throw new Error('Invalid ASSISTANT_PROVIDER.');
  const key = (kind === 'openai' ? env.OPENAI_API_KEY : env.GEMINI_API_KEY)?.trim();
  const model = env.ASSISTANT_MODEL?.trim();
  if (!key || !model || !/^[a-zA-Z0-9._-]{1,100}$/.test(model)) {
    throw new Error('Configure the assistant provider key and ASSISTANT_MODEL.');
  }

  const endpoint = kind === 'openai' ? 'https://api.openai.com/v1/chat/completions'
    : 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

  return {
    name: kind,
    async answer({ topic, passages }, signal) {
      const response = await transport(endpoint, {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          ...(kind === 'openai' ? { max_completion_tokens: 1000, store: false } : { max_tokens: 1000 }),
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Return exactly one of the provided candidate JSON objects, unchanged. Select the candidate most relevant to the approved topic. Do not generate new text, advice, or citations.' },
            { role: 'user', content: JSON.stringify({ topic, candidates: passages.map(passageResponse) }) },
          ],
        }),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        throw new Error('Assistant provider unavailable.');
      }
      const data = envelope.parse(await readBoundedJson(response));
      let output: unknown;
      try {
        output = JSON.parse(data.choices[0].message.content);
      } catch {
        output = null;
      }
      return { output, inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens };
    },
  };
}
