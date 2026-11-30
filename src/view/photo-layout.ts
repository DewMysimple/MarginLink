import type { Box, PhotoPlacement, Side } from '../types';
import { freeTop, type LayoutRect } from './layout-engine';

// Below this width the original paragraph is a more legible home for a thumbnail.
export const MIN_PHOTO_LANE = 64;
export interface PhotoSize { width: number; height: number }

export function fitPhoto(natural: PhotoSize, maxWidth: number, maxHeight: number): PhotoSize {
  const scale = Math.min(1, maxWidth / natural.width, maxHeight / natural.height);
  return { width: Math.max(1, Math.round(natural.width * scale)), height: Math.max(1, Math.round(natural.height * scale)) };
}

export function placePhoto(size: PhotoSize, anchorY: number, bands: Record<Side, Box>, bounds: Pick<Box, 'top' | 'bottom'>,
  mode: Exclude<PhotoPlacement, 'inline'>, preferred: Side, occupied: readonly LayoutRect[]): (LayoutRect & { side: Side }) | undefined {
  const first = mode === 'balanced' ? preferred : mode;
  let best: (LayoutRect & { side: Side }) | undefined;
  for (const side of [first, first === 'right' ? 'left' : 'right'] as const) {
    const band = bands[side], space = band.right - band.left;
    if (space < MIN_PHOTO_LANE) continue;
    const { width, height } = fitPhoto(size, space, size.height);
    if (height > bounds.bottom - bounds.top) continue;
    const candidate = { x: side === 'left' ? band.right - width : band.left, y: anchorY, width, height };
    const y = freeTop(candidate, occupied, bounds.top, bounds.bottom - height);
    if (y === undefined) continue;
    if (!best || Math.abs(y - anchorY) < Math.abs(best.y - anchorY)) best = { ...candidate, y, side };
    if (mode !== 'balanced' || y === anchorY) break;
  }
  return best;
}
