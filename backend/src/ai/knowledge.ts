import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { citationSchema, type Citation } from './schema.js';

const metadataSchema = citationSchema.extend({
  version: z.literal(1),
  aliases: z.array(z.string().min(2).max(70)).min(1).max(20),
}).strict();

export interface Passage {
  citation: Citation;
  text: string;
}

const words = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const phrase = (text: string) => ' ' + words(text).join(' ') + ' ';

export function loadKnowledge(directory = join(__dirname, 'knowledge')) {
  const documents = readdirSync(directory).filter((name) => name.endsWith('.md')).sort().map((name) => {
    const raw = readFileSync(join(directory, name), 'utf8').replace(/\r\n/g, '\n');
    const match = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(raw);
    if (!match) throw new Error('Invalid assistant knowledge format.');
    const { title, source, verifiedDate, aliases } = metadataSchema.parse(JSON.parse(match[1]));
    const citation = { title, source, verifiedDate };
    const passages: Passage[] = match[2].split(/^## .*$/m).map((block) => block.trim())
      .filter(Boolean).flatMap((block) => block.split(/\n\s*\n/)).map((text) => {
        if (text.length > 1200) throw new Error('Assistant knowledge paragraph is too long.');
        return { citation, text };
      });
    if (!passages.length) throw new Error('Empty assistant knowledge document.');
    return { title, aliases, passages };
  });
  if (!documents.length) throw new Error('Assistant knowledge is missing.');

  const tokens = documents.map((document) => words(document.aliases.join(' ') + ' ' + document.passages.map((p) => p.text).join(' ')));
  const documentFrequency = new Map<string, number>();
  for (const entry of tokens) for (const term of new Set(entry)) {
    documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }

  function embed(terms: string[]) {
    const vector = new Map<string, number>();
    for (const term of terms) {
      const frequency = documentFrequency.get(term);
      if (frequency) vector.set(term, (vector.get(term) ?? 0) + Math.log(1 + documents.length / frequency));
    }
    const norm = Math.hypot(...vector.values());
    return new Map([...vector].map(([term, weight]) => [term, weight / norm]));
  }
  const vectors = tokens.map(embed);

  return {
    retrieve(query: string) {
      const normalized = phrase(query);
      const vector = embed(words(query));
      const ranked = documents.flatMap((document, i) => {
        const matches = document.aliases.filter((alias) => normalized.includes(phrase(alias)));
        if (!matches.length) return [];
        const lexical = Math.max(...matches.map((alias) => words(alias).length));
        const cosine = [...vector].reduce((sum, [term, weight]) => sum + weight * (vectors[i].get(term) ?? 0), 0);
        return [{ document, score: lexical + cosine }];
      }).sort((a, b) => b.score - a.score);
      if (!ranked.length) return null;
      // One source per answer. Topic order and passage text come from reviewed content.
      return ranked[0].document;
    },
  };
}

export type Knowledge = ReturnType<typeof loadKnowledge>;
