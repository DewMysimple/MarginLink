import { prepareFuzzySearch, sortSearchResults } from 'obsidian';
import { englishWordFamily } from './english-word-family';

type VaultFile = { path: string };
export interface FileMatch<T> { file: T; kind: 'literal' | 'related' | 'fuzzy' }
interface SearchField {
  path: string;
  foldedPath: string;
  name: string;
  basename: string;
  originalBasename: string;
  nameWords?: string[];
  pathWords?: string[];
}

const fields = new WeakMap<VaultFile, SearchField>();
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const limit = 100;
const fold = (text: string) => text.normalize('NFC').toLowerCase();

function words(text: string): string[] {
  const separated = text.normalize('NFC').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(\p{Script=Han}+)/gu, ' $1 ');
  return separated.toLowerCase().match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? [];
}

function fieldFor(file: VaultFile): SearchField {
  const previous = fields.get(file);
  if (previous?.path === file.path) return previous;
  const foldedPath = fold(file.path);
  const filename = file.path.slice(file.path.lastIndexOf('/') + 1);
  const dot = filename.lastIndexOf('.');
  const originalBasename = dot > 0 ? filename.slice(0, dot) : filename;
  const field = { path: file.path, foldedPath, name: fold(filename), basename: fold(originalBasename), originalBasename };
  fields.set(file, field);
  return field;
}

interface Term { text: string; probe: string; family?: string }
function matchWords(terms: readonly Term[], candidates: readonly string[]): 'literal' | 'related' | undefined {
  let related = false;
  for (const term of terms) {
    if (candidates.includes(term.text)) continue;
    if (!term.family || !candidates.some(word => word.startsWith(term.probe) && englishWordFamily(word) === term.family)) return;
    related = true;
  }
  return related ? 'related' : 'literal';
}

enum Rank { ExactPath, ExactName, NameWords, NameSubstring, RelatedBasename, RelatedName, PathLiteral, PathWords, RelatedPath }
function rankFile(field: SearchField, query: string, terms: Term[]): Rank | undefined {
  if (field.foldedPath === query) return Rank.ExactPath;
  if (field.basename === query || field.name === query) return Rank.ExactName;
  // Most paths share no plausible word with a given query. Tokenize lazily,
  // using the original case so "automaticallyGenerated" splits correctly.
  const possible = terms.length > 0 && terms.every(term => field.foldedPath.includes(term.probe));
  let nameMatch;
  if (possible) {
    field.nameWords ??= words(field.originalBasename);
    nameMatch = matchWords(terms, field.nameWords);
    if (nameMatch === 'literal') return Rank.NameWords;
  }
  if (field.name.includes(query)) return Rank.NameSubstring;
  if (nameMatch === 'related') return field.nameWords?.length === terms.length ? Rank.RelatedBasename : Rank.RelatedName;
  if (field.foldedPath.includes(query)) return Rank.PathLiteral;
  if (possible) {
    field.pathWords ??= words(field.path);
    const pathMatch = matchWords(terms, field.pathWords);
    if (pathMatch) return pathMatch === 'literal' ? Rank.PathWords : Rank.RelatedPath;
  }
}

export function findFileMatches<T extends VaultFile>(files: readonly T[], input: string): FileMatch<T>[] {
  const trimmed = input.trim();
  const query = fold(trimmed);
  if (!query) return files.slice(0, limit).map(file => ({ file, kind: 'literal' }));
  // Punctuation in explicit paths, extensions and names like "C++" carries
  // meaning. Keep literal and host fuzzy search for those queries.
  const terms = /^[\p{L}\p{M}\p{N}]+(?:[\s_-]+[\p{L}\p{M}\p{N}]+)*$/u.test(query)
    ? [...new Set(words(trimmed))].map(text => {
      const family = englishWordFamily(text);
      return { text, family, probe: family ? text.slice(0, 2) : text };
    }) : [];
  const ranked: { file: T; rank: Rank; field: SearchField }[] = [];
  const remaining: T[] = [];
  for (const file of files) {
    const field = fieldFor(file);
    const rank = rankFile(field, query, terms);
    if (rank === undefined) remaining.push(file);
    else ranked.push({ file, rank, field });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.field.basename.length - b.field.basename.length ||
    a.file.path.length - b.file.path.length || collator.compare(a.file.path, b.file.path));
  const found = ranked.slice(0, limit).map(({ file, rank }): FileMatch<T> => ({
    file, kind: rank === Rank.RelatedBasename || rank === Rank.RelatedName || rank === Rank.RelatedPath ? 'related' : 'literal'
  }));
  if (found.length < limit && remaining.length) {
    const fuzzy = prepareFuzzySearch(trimmed);
    const matches = remaining.flatMap(file => {
      const match = fuzzy(file.path);
      return match ? [{ file, match }] : [];
    });
    sortSearchResults(matches);
    for (const { file } of matches.slice(0, limit - found.length)) found.push({ file, kind: 'fuzzy' });
  }
  return found;
}
