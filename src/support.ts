import { expand } from './lexicon.ts';

/** Words too common, in a reply or in a statute, to show that a provision states a sentence. */
const COMMON = new Set(
  (
    'the and for that this with from have has had not but are was were you your they them their his her its can may ' +
    'must shall will would should could who whom which what when where any all one two also than then there here been ' +
    'being into out off per such only does did done about over under after before more most other some each both ' +
    'between within without upon against still even just very too our ours she him himself law act section says say ' +
    'said person people someone anyone police officer court means mean give gives given make makes made get gets take ' +
    'takes taken'
  ).split(' '),
);
const SUFFIXES: [end: string, becomes: string][] = [
  ['ations', ''],
  ['ation', ''],
  ['ments', ''],
  ['ment', ''],
  ['ings', ''],
  ['ing', ''],
  ['edly', ''],
  ['ed', ''],
  ['ly', ''],
  ['ies', 'y'],
  ['es', ''],
  ['s', ''],
];
const SHORTEST = 4;
const LONGEST = 6;

/** "decently" and "decent", "registered" and "registration" compare as one word. */
const stem = (word: string): string => {
  for (const [end, becomes] of SUFFIXES) {
    if (word.endsWith(end) && word.length - end.length + becomes.length >= SHORTEST) {
      return (word.slice(0, -end.length) + becomes).slice(0, LONGEST);
    }
  }
  return word.slice(0, LONGEST);
};

const telling = (text: string): string[] => [...new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 2 && !COMMON.has(w)))];

/** How many words of a sentence can show which provision states it. */
export const tellingWords = (sentence: string): number => telling(sentence).length;

/** A sentence without the words of an Act's name: naming the Act says nothing of what one of its provisions states. */
export function unnamed(sentence: string, title: string): string {
  const name = new Set((title.toLowerCase().match(/[a-z]+/g) ?? []).map(stem));
  return sentence.replace(/[A-Za-z]+/g, (word) => (name.has(stem(word.toLowerCase())) ? '' : word));
}

/** The words of a provision, as a sentence is compared with them. */
export const lawWords = (text: string): Set<string> => new Set(telling(text).map(stem));

/**
 * How much of a sentence each provision states, from 0 to 1: the share of the sentence's words that are in the
 * provision, each word weighted by how few of the provisions have it. An everyday word also counts when the statute
 * word it stands for is there, so "lawyer" is found in "legal practitioner".
 */
export function support(sentence: string, provisions: Map<string, Set<string>>): Map<string, number> {
  const scores = new Map<string, number>([...provisions.keys()].map((ref) => [ref, 0]));
  let total = 0;
  for (const word of telling(sentence)) {
    const forms = [...new Set(expand([word]).map(stem))];
    const has = [...provisions].filter(([, words]) => forms.some((f) => words.has(f))).map(([ref]) => ref);
    const weight = Math.log(1 + provisions.size / (1 + has.length));
    total += weight;
    for (const ref of has) scores.set(ref, (scores.get(ref) ?? 0) + weight);
  }
  if (total) for (const [ref, got] of scores) scores.set(ref, got / total);
  return scores;
}
