import type { TFile } from 'obsidian';

export type Side = 'left' | 'right';
export interface Box { left: number; right: number; top: number; bottom: number }
export interface WikilinkOccurrence {
  raw: string;
  start: number;
  end: number;
  target: string;
  alias?: string;
  label: string;
}
export interface Range { start: number; end: number }
export interface ResolvedLink { file: TFile | null; subpath: string; target: string }
export interface Anchor {
  key: string;
  occurrence: WikilinkOccurrence;
  rect: Box;
  fragments: Box[];
  element?: HTMLElement;
  layoutKey?: string;
}
export type LineMode = 'none' | 'hover' | 'always' | 'numbers';
export const LINE_MODE_OPTIONS: Record<LineMode, string> = {
  always: '始终显示连线', hover: '悬停或聚焦时显示', none: '隐藏连线保留卡片', numbers: '仅显示编号'
};
export type LineStyle = 'curve' | 'straight' | 'elbow';
export type CardShape = 'horizontal' | 'square' | 'icon';
export type GroupMode = 'none' | 'folder' | 'type';
export const GROUP_OPTIONS: Record<GroupMode, string> = { none: '无', folder: '文件夹', type: '文件类型' };
export type PlacementMode = 'auto' | 'free' | 'snap' | 'manual';
export const MAX_EDGE_PADDING = 300;
export const PHOTO_PLACEMENTS = { balanced: '自动分布在两侧', left: '优先左侧', right: '优先右侧', inline: '正文原位' } as const;
export type PhotoPlacement = keyof typeof PHOTO_PLACEMENTS;
export const MIN_PHOTO_SIZE = 80;
export const MAX_PHOTO_SIZE = 240;
export const PLACEMENT_MODE_OPTIONS: Record<PlacementMode, string> = {
  manual: '完全手动', free: '自由拖动（自动初排）', snap: '智能吸附（自动初排）', auto: '自动排列'
};
export interface Preferences {
  photoPlacement: PhotoPlacement;
  photoSize: number;
  mergeReferences: boolean;
  enabled: boolean;
  recognizeHtml: boolean;
  recognizeXmind: boolean;
  lines: LineMode;
  density: 'auto' | 'compact';
  layout: 'balanced' | 'left' | 'right';
  placementMode: PlacementMode;
  groupMode: GroupMode;
  lineStyle: LineStyle;
  lineWidth: number;
  lineOpacity: number;
  lineColor: 'theme' | 'purple' | 'blue' | 'green' | 'gray';
  cardShape: CardShape;
  cardSize: 'small' | 'medium' | 'large';
  cardRadius: number;
  cardBorder: boolean;
  cardShadow: 'none' | 'subtle' | 'strong';
  showPath: boolean;
  edgePadding: number;
  snapGrid: number;
  hoverFeedback: boolean;
  dragHints: boolean;
  reduceMotion: boolean;
  newNoteFolders: string[];
  newNoteDefault: number;
}
export const DEFAULT_PREFERENCES: Preferences = {
  photoPlacement: 'balanced', photoSize: 144,
  mergeReferences: false, recognizeHtml: true, recognizeXmind: true, groupMode: 'none',
  enabled: true, lines: 'always', density: 'auto', layout: 'balanced', placementMode: 'free',
  lineStyle: 'curve', lineWidth: 1.5, lineOpacity: 0.65, lineColor: 'theme',
  cardShape: 'square', cardSize: 'medium', cardRadius: 8, cardBorder: true,
  cardShadow: 'subtle', showPath: true, edgePadding: 16, snapGrid: 12,
  newNoteFolders: ['', '', ''], newNoteDefault: 0,
  hoverFeedback: true, dragHints: true, reduceMotion: false
};
export function ownRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.create(null);
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(DEFAULT_PREFERENCES)) if (Object.hasOwn(value, key)) result[key] = (value as Record<string, unknown>)[key];
  return result;
}
export function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
// Explicit whitelist; prototype/injected relation properties never enter preferences.
export function readPreferences(value: unknown): Preferences {
  const v = ownRecord(value);
  const choice = <T extends string>(key: keyof Preferences, values: readonly T[], fallback: T): T => values.includes(v[key] as T) ? v[key] as T : fallback;
  const bool = (key: keyof Preferences) => typeof v[key] === 'boolean' ? v[key] as boolean : DEFAULT_PREFERENCES[key] as boolean;
  return {
    photoPlacement: choice('photoPlacement', Object.keys(PHOTO_PLACEMENTS) as PhotoPlacement[], DEFAULT_PREFERENCES.photoPlacement),
    photoSize: Math.round(finiteNumber(v.photoSize, DEFAULT_PREFERENCES.photoSize, MIN_PHOTO_SIZE, MAX_PHOTO_SIZE)),
    mergeReferences: bool('mergeReferences'), enabled: bool('enabled'),
    groupMode: choice('groupMode', Object.keys(GROUP_OPTIONS) as GroupMode[], 'none'),
    recognizeHtml: bool('recognizeHtml'), recognizeXmind: bool('recognizeXmind'),
    lines: choice('lines', Object.keys(LINE_MODE_OPTIONS) as LineMode[], DEFAULT_PREFERENCES.lines),
    density: v.density === 'compact' ? 'compact' : 'auto',
    layout: choice('layout', ['balanced', 'left', 'right'], 'balanced'),
    placementMode: choice('placementMode', Object.keys(PLACEMENT_MODE_OPTIONS) as PlacementMode[], DEFAULT_PREFERENCES.placementMode),
    lineStyle: choice('lineStyle', ['curve', 'straight', 'elbow'], 'curve'),
    lineWidth: Math.round(finiteNumber(v.lineWidth, 1.5, 1, 5) * 2) / 2,
    lineOpacity: finiteNumber(v.lineOpacity, 0.65, 0.1, 1),
    lineColor: choice('lineColor', ['theme', 'purple', 'blue', 'green', 'gray'], 'theme'),
    cardShape: choice('cardShape', ['horizontal', 'square', 'icon'], DEFAULT_PREFERENCES.cardShape),
    cardSize: choice('cardSize', ['small', 'medium', 'large'], 'medium'),
    cardRadius: finiteNumber(v.cardRadius, 8, 0, 20), cardBorder: bool('cardBorder'),
    cardShadow: choice('cardShadow', ['none', 'subtle', 'strong'], 'subtle'), showPath: bool('showPath'),
    edgePadding: finiteNumber(v.edgePadding, 16, 8, MAX_EDGE_PADDING), snapGrid: finiteNumber(v.snapGrid, 12, 4, 32),
    newNoteFolders: [0, 1, 2].map(index => {
      const folder = Array.isArray(v.newNoteFolders) ? v.newNoteFolders[index] : undefined;
      return typeof folder === 'string' ? folder : '';
    }),
    newNoteDefault: [0, 1, 2].includes(v.newNoteDefault as number) ? v.newNoteDefault as number : 0,
    hoverFeedback: bool('hoverFeedback'), dragHints: bool('dragHints'), reduceMotion: bool('reduceMotion')
  };
}
export interface RelativePosition { side: Side; xNormalized: number; yOffset: number }
// yOffset is measured in current text line heights; never a window pixel coordinate.
export interface PersistedLayout extends RelativePosition { source: string; key: string; updated: number; origin?: 'initial' | 'manual' }
export interface StoredData { schemaVersion: 2; preferences: Preferences; layouts: PersistedLayout[] }
