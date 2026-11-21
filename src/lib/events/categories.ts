import type { Category } from './model';

const RULES: [RegExp, Category][] = [
  [/comedy|stand.?up|improv/i, 'comedy'],
  [
    /concert|music(?!al)|\bband|\bdj\b|jazz|\brock\b|hip.?hop|\brap\b|country|blues|classical|symphony|orchestra|opera|\bedm\b|electronic|\bfolk\b|punk|metal|\bindie\b|r&b|\bsoul\b|reggae|\blatin\b/i,
    'music',
  ],
  [/theat(er|re)|broadway|musical|\bplays?\b|ballet|\bdance|performing/i, 'theatre'],
  [
    /sport|football|soccer|basketball|baseball|hockey|tennis|\bgolf|\bracing\b|nascar|wrestling|\bufc\b|\bmma\b|boxing|rodeo|marathon/i,
    'sports',
  ],
  [/family|\bkids\b|children|circus|ice show|disney/i, 'family'],
  [/\bfilm|movie|cinema|screening/i, 'film'],
  [/\bfood|\bdrink|\bwine|\bbeer|brew|tasting|culinary|\bmarket/i, 'food'],
  [/\barts?\b|museum|gallery|exhibit|literary|\bbook|lecture|\btalk\b/i, 'arts'],
  [/community|meetup|volunteer|\bclass(es)?\b|workshop|\bfair\b|parade|holiday/i, 'community'],
];

/**
 * Maps source labels (genres, segments, taxonomies, titles) to the app's categories. Pass the
 * most specific label first: the first label that matches any rule decides.
 */
export function categorize(...labels: (string | undefined | null)[]): Category {
  for (const label of labels) {
    if (!label) continue;
    for (const [pattern, category] of RULES) if (pattern.test(label)) return category;
  }
  return 'other';
}
