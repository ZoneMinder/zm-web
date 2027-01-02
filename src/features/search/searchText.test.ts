import { describe, expect, it } from 'vitest';
import { answerParts, matchParts } from './searchText';

describe('answerParts', () => {
  it('turns cited events into links, and leaves the rest as text', () => {
    expect(answerParts('A van came twice [event 101], then left [events 102, 103].', new Set([101, 102, 103]))).toEqual([
      { text: 'A van came twice ' }, { eventId: 101 }, { text: ', then left ' }, { eventId: 102 }, { text: ' ' }, { eventId: 103 }, { text: '.' },
    ]);
  });
  it('does not link an event that is not in the results', () => {
    expect(answerParts('Seen in [event 999].', new Set([101]))).toEqual([{ text: 'Seen in [event 999].' }]);
  });
  it('leaves other brackets alone', () => {
    expect(answerParts('Plate [ABC 123]', new Set([123]))).toEqual([{ text: 'Plate [ABC 123]' }]);
  });
});

describe('matchParts', () => {
  const marked = (text: string, q: string) => matchParts(text, q).filter((p) => p.match).map((p) => p.text);
  it('marks the words of the question in the text', () => {
    expect(marked('A red van stops at the gate. Two vans leave.', 'the Red van')).toEqual(['red', 'van', 'vans']);
    expect(matchParts('A red van', 'red').map((p) => p.text).join('')).toBe('A red van');
  });
  it('matches whole words, not letters inside one', () => {
    expect(marked('A cardboard box and a car', 'car')).toEqual(['car']);
  });
  it('marks nothing when the text means the same in other words', () => {
    expect(marked('A lorry parks', 'truck')).toEqual([]);
    expect(marked('A lorry parks', '???')).toEqual([]);
  });
  it('works in a language other than English', () => {
    expect(marked('Ein Mann an der Tür', 'mann tür')).toEqual(['Mann', 'Tür']);
  });
});
