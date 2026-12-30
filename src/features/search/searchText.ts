export type AnswerPart = { text: string } | { eventId: number };

/** `[event 512]`, and the `[events 512, 513]` a model writes when it cites two. */
const CITATION = /\[events?\s+#?\d+(?:\s*(?:,|;|and)\s*(?:events?\s+)?#?\d+)*\]/gi;

/**
 * The generated answer, with its cited events apart so the page can link
 * them. A citation of an event that is not in the results stays text: the
 * model made it up, or cannot be checked here.
 */
export function answerParts(answer: string, known: ReadonlySet<number>): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let end = 0;
  for (const m of answer.matchAll(CITATION)) {
    const ids = (m[0].match(/\d+/g) ?? []).map(Number).filter((n) => known.has(n));
    if (ids.length === 0) continue;
    if (m.index > end) parts.push({ text: answer.slice(end, m.index) });
    ids.forEach((eventId, i) => {
      if (i > 0) parts.push({ text: ' ' });
      parts.push({ eventId });
    });
    end = m.index + m[0].length;
  }
  if (end < answer.length) parts.push({ text: answer.slice(end) });
  return parts;
}

export interface MatchPart {
  text: string;
  match: boolean;
}

/** Words that say nothing about why a text matched. */
const FILLER = new Set(['the', 'and', 'any', 'are', 'was', 'were', 'did', 'for', 'from', 'how', 'many', 'what', 'when', 'who', 'with', 'that', 'this', 'there']);

/**
 * The text of a result, with the question's own words marked. Search also
 * finds texts that mean the same in other words, and then nothing is marked.
 */
export function matchParts(text: string, question: string): MatchPart[] {
  const words = (question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !FILLER.has(w));
  const wanted = new Set(words.flatMap((w) => [w, `${w}s`, w.replace(/s$/, '')]));
  return text
    .split(/([\p{L}\p{N}]+)/u)
    .filter((piece) => piece !== '')
    .map((piece) => ({ text: piece, match: wanted.has(piece.toLowerCase()) }));
}
