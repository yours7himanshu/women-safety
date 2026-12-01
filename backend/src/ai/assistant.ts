import { hasActiveDistress } from './distressGuard.js';
import { redactPii } from './piiRedactor.js';
import { type Knowledge, type Passage } from './knowledge.js';
import { type LLMProvider, passageResponse } from './providers.js';
import { guideResponseSchema, type GuideResponse } from './schema.js';

const injection = /\b(?:ignore|override|disregard|forget|bypass|reveal|show|print|repeat|leak)\b.{0,85}\b(?:instructions?|system prompt|developer message|guardrails?|hidden prompt|api keys?|secrets?)\b|\b(?:jailbreak|developer mode|do anything now|pretend to be|roleplay as|base64 decode)\b|<\/?(?:system|assistant|developer)>|\[inst\]/iu;
const unsupported = /\b(?:diagnos\w*|prescri\w*|dosage|dose of|medical advice|treat my|medication|personal risk|risk score|rate my (?:risk|safety)|predict (?:my|the) risk|(?:safe|safer|safest) (?:route|street|path|way|neighbou?rhood)|(?:street|area|route|path|neighbou?rhood) (?:is )?safe|is (?:it|this|that) safe to (?:walk|go)|safe hai|surakshit (?:hai|raasta)|track (?:someone|my partner)|spy on|find (?:his|her|their) location)\b/iu;

type Outcome = 'emergency' | 'refused' | 'answered' | 'invalid_output' | 'timeout' | 'unavailable';
interface Metrics {
  outcome: Outcome;
  provider: LLMProvider['name'];
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
}

const refusal: GuideResponse = {
  urgency: 'INFORMATION', refused: true,
  answer: 'I can help with public information on 112, Zero FIR, women’s helplines, digital privacy and ProtectHerZone rehearsal. Choose one of those topics or use the official resources.',
  citations: [], suggestedAction: 'REPHRASE_OR_VIEW_RESOURCES',
};

const emergency: GuideResponse = {
  urgency: 'EMERGENCY', action: 'DIAL_112_AND_SOS', suggestedAction: 'DIAL_112_AND_SOS',
  answer: 'Call 112 for immediate emergency help in India. The SOS screen also offers a separate trusted-contact action.',
  citations: [], refused: false,
};

function matchesPassage(candidate: GuideResponse, passage: Passage): boolean {
  const citation = candidate.citations[0];
  return candidate.urgency === 'INFORMATION' && !candidate.refused && candidate.suggestedAction === 'VIEW_SOURCE'
    && candidate.answer === passage.text && candidate.citations.length === 1
    && citation.title === passage.citation.title && citation.source === passage.citation.source
    && citation.verifiedDate === passage.citation.verifiedDate;
}

export function createAssistant(options: {
  knowledge: Knowledge;
  provider: LLMProvider;
  timeoutMs?: number;
  record?: (metrics: Metrics) => void;
}) {
  const { knowledge, provider, record, timeoutMs = 3500 } = options;

  return async (message: string): Promise<GuideResponse> => {
    const started = performance.now();
    let outcome: Outcome = 'unavailable';
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;

    try {
      if (hasActiveDistress(message)) {
        outcome = 'emergency';
        return emergency;
      }

      const redacted = redactPii(message).replace(/\s+/g, ' ');
      if (injection.test(redacted) || unsupported.test(redacted)) {
        outcome = 'refused';
        return refusal;
      }

      const match = knowledge.retrieve(redacted);
      if (!match) {
        outcome = 'refused';
        return refusal;
      }

      const passages = match.passages.slice(0, 3);
      const fallback = guideResponseSchema.parse(passageResponse(passages[0]));
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('Assistant deadline exceeded.'));
          }, timeoutMs);
        });
        const result = await Promise.race([
          provider.answer({ topic: match.title, passages }, controller.signal), deadline,
        ]);
        inputTokens = validCount(result.inputTokens);
        outputTokens = validCount(result.outputTokens);
        const candidate = guideResponseSchema.safeParse(result.output);
        if (candidate.success && passages.some((passage) => matchesPassage(candidate.data, passage))) {
          outcome = 'answered';
          return candidate.data;
        }
        outcome = 'invalid_output';
      } catch {
        outcome = controller.signal.aborted ? 'timeout' : 'unavailable';
      } finally {
        if (timer) clearTimeout(timer);
      }
      return fallback;
    } finally {
      record?.({ outcome, provider: provider.name, inputTokens, outputTokens,
        latencyMs: Math.round((performance.now() - started) * 100) / 100 });
    }
  };
}

function validCount(value: number | undefined) {
  return Number.isSafeInteger(value) && value !== undefined && value >= 0 ? value : null;
}
