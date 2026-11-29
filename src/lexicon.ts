/**
 * Everyday English and Nigerian Pidgin words mapped to the words statutes use. A question about
 * a "lawyer" has to reach text that says "legal practitioner". Expansion adds words to a query,
 * it never removes the ones the person typed.
 */
const GROUPS: [from: string, to: string][] = [
  ['lawyer lawyers barrister solicitor counsel advocate', 'legal practitioner'],
  ['family relatives relation parents', 'kin relative notifying'],
  ['wife husband mother father brother sister son daughter aunty uncle cousin', 'kin'],
  ['reason reasons why grounds explain explained', 'cause'],
  ['evict evicted eviction evicting', 'eject ejectment forcibly'],
  ['personality entity', 'body corporate incorporation'],
  ['cell lock locked lockup keep kept keeping hold held holding', 'detained detention custody'],
  ['phone phones whatsapp messages chats laptop', 'telephone correspondence privacy property'],
  ['beat beating beaten flog flogged slap slapped brutality', 'torture inhuman degrading'],
  ['handcuff handcuffs chain chained tie tied', 'handcuffed bound restraint'],
  ['owe owes owing owed debt debts loan borrowed', 'civil wrong breach contract'],
  ['belongings things items cash wallet bag', 'property inventory'],
  ['collect collected seize seized took', 'taken recovered'],
  ['woman women female lady girl man male', 'sex'],
  ['illegal illegally wrongly wrongful wrongfully unlawful', 'unlawfully'],
  ['sue damages', 'compensation redress apology'],
  ['afford poor', 'aid legal representation'],
  ['translator translate interpret', 'interpreter'],
  ['confess confession', 'confessional statement'],
  ['resist resisting struggle drag dragging', 'violence escape'],
  ['pick picked nab nabbed', 'arrested taken'],
  ['judge magistrate', 'court'],
  ['check unlock', 'search'],
  ['run ran', 'escape'],
  ['dpo', 'officer charge station'],
  ['bounce bounced bounces bouncing', 'dishonoured'],
  ['fake', 'counterfeit adulterated'],
  ['cheat cheating cheated leak leaked', 'malpractice'],
  ['pretend pretending pretended scam scammed dupe duped', 'pretence defraud'],
  // Pidgin
  ['carry catch', 'arrested taken'],
  ['mama mumsy', 'mother'],
  ['papa popsy', 'father'],
  ['pikin', 'child'],
  ['padi', 'friend'],
  ['comot', 'release released'],
  ['sabi', 'understand speak'],
  ['gree', 'refuse'],
  ['oyibo', 'english'],
  ['moto', 'vehicle'],
];

const LEXICON = new Map<string, string[]>();
for (const [from, to] of GROUPS) {
  for (const word of from.split(' ')) LEXICON.set(word, [...(LEXICON.get(word) ?? []), ...to.split(' ')]);
}

/** The statute word an everyday word stands for first, if it stands for any. */
export const standsFor = (word: string): string | undefined => LEXICON.get(word)?.[0];

/** The words given, followed by the statute words they stand for. No duplicates. */
export function expand(words: string[]): string[] {
  return [...new Set([...words, ...words.flatMap((w) => LEXICON.get(w) ?? [])])];
}
