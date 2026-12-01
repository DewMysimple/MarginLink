import { describe, expect, it, vi } from 'vitest';
import { findFileMatches } from '../src/core/file-search';

// Only the host owns fuzzy scores. Give the fallback two deliberately weak
// matches to verify that its ordering survives below the lexical matches.
vi.mock('obsidian', () => ({
  prepareFuzzySearch: () => (path: string) => path.startsWith('Loose/')
    ? { score: path.includes('better') ? 2 : 1 } : null,
  sortSearchResults: (rows: { match: { score: number } }[]) => rows.sort((a, b) => b.match.score - a.match.score)
}));
const files = (...paths: string[]) => paths.map(path => ({ path }));

describe('ranking filenames and paths in the existing-file picker', () => {
  it('orders the exact vocabulary entry, title words, related forms, folders and native fuzzy hits', () => {
    const corpus = files('Loose/low.md', 'automated/other.md', 'Vocabulary/automatically.html', 'Loose/better.md',
      'Vocabulary/automated.html', 'Vocabulary/automatically-saved.html', 'Docs/automated pipeline.md', 'Notes/automobile.html');
    expect(findFileMatches(corpus, ' AUTOMATED ').map(({ file, kind }) => [file.path, kind])).toEqual([
      ['Vocabulary/automated.html', 'literal'], ['Docs/automated pipeline.md', 'literal'],
      ['Vocabulary/automatically.html', 'related'], ['Vocabulary/automatically-saved.html', 'related'],
      ['automated/other.md', 'literal'], ['Loose/better.md', 'fuzzy'], ['Loose/low.md', 'fuzzy']
    ]);
    expect(findFileMatches(corpus, 'automatically').find(hit => hit.file.path === 'Vocabulary/automated.html')?.kind).toBe('related');
  });

  it('recognizes other families, compound filenames and mixed-language paths without equating short stems', () => {
    const corpus = files('术语/自动automaticallyGenerated报告.md', '目录/automatically/操作指南.md',
      'Terms/run.html', 'Terms/runs.html', 'Terms/runtime.html', 'Terms/studies.html', 'Terms/generic.html', 'Terms/automotive.html');
    const paths = (query: string) => findFileMatches(corpus, query).map(hit => hit.file.path);
    expect(paths('automated')).toEqual(corpus.slice(0, 2).map(file => file.path));
    expect(paths('running')).toEqual(['Terms/run.html', 'Terms/runs.html']);
    expect(paths('studied')).toEqual(['Terms/studies.html']);
    expect(paths('general')).toEqual([]);
  });

  it('requires every word in a phrase, allowing exact and related words across separators or folders', () => {
    const corpus = files('automatically-tested.md', 'testing/automatic.md', 'testing/design.md', 'automatically-saved.md');
    expect(findFileMatches(corpus, 'automated testing').map(({ file, kind }) => [file.path, kind])).toEqual([
      ['automatically-tested.md', 'related'], ['testing/automatic.md', 'related']
    ]);
  });

  it('preserves literal extensions, meaningful punctuation, Chinese queries and canonical Unicode', () => {
    const corpus = files('词汇/自动化工具.md', '词汇/C++.html', '词汇/C#.html', '词汇/automated.html',
      '词汇/automatically.md', 'Café.md', 'automated.html');
    const paths = (query: string) => findFileMatches(corpus, query).map(hit => hit.file.path);
    expect(paths('C++')).toEqual(['词汇/C++.html']);
    expect(paths('自动化')).toEqual(['词汇/自动化工具.md']);
    expect(paths('cafe\u0301')).toEqual(['Café.md']);
    expect(paths('automated.html')).toEqual(['automated.html', '词汇/automated.html']);
    expect(paths('词汇/automated.html')).toEqual(['词汇/automated.html']);
  });

  it('applies the result cap after ranking and uses the live file identity and path after a rename', () => {
    const corpus = files(...Array.from({ length: 140 }, (_, i) => `Loose/${i}.md`), '词汇/automatically.html', '词汇/automated.md');
    const found = findFileMatches(corpus, 'automated');
    expect(found).toHaveLength(100);
    expect(found.slice(0, 2).map(hit => hit.file)).toEqual([corpus.at(-1), corpus.at(-2)]);
    expect(findFileMatches(corpus, '').map(hit => hit.file)).toEqual(corpus.slice(0, 100));
    const renamed = corpus.at(-2)!;
    renamed.path = '词汇/studies.html';
    expect(findFileMatches([renamed], 'automated')).toEqual([]);
    expect(findFileMatches([renamed], 'studied')).toEqual([{ file: renamed, kind: 'related' }]);
  });
});
