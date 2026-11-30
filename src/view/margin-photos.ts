import { Modal, type App } from 'obsidian';
import type { Box, Side } from '../types';
import { CARD_GAP, lane, type LayoutInput, type LayoutRect } from './layout-engine';
import type { NativeScrollLayer } from './native-scroll-layer';
import { fitPhoto, MIN_PHOTO_LANE, placePhoto, type PhotoSize } from './photo-layout';

interface Photo {
  image: HTMLImageElement;
  frame: HTMLElement;
  thumbnail?: HTMLButtonElement;
  painted?: string;
  placementStyle?: string;
  compactWidth?: number;
  reservedHeight?: number;
  preferred: Side;
}

const sourceClass = 'margin-link-photo-source';
const compactClass = 'margin-link-photo-compact';
const rowClass = 'margin-link-photo-row';
const excluded = '.margin-link-decoration-layer, .markdown-embed, .internal-embed:not(.image-embed), .metadata-container, pre, code, button, img.emoji, .cm-preview-code-block, [class^="block-language-"]';

function labelOf(photo: Photo): string {
  const filename = photo.frame.classList.contains('internal-embed') ? photo.frame.getAttribute('src') : '';
  return photo.image.alt || photo.frame.getAttribute('alt') || filename || '照片';
}

// Draw from the host's decoded image. This also works with cross-origin
// photos: the bitmap is only displayed, never read back or serialized.
function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, size: PhotoSize): boolean {
  const dpr = Math.min(3, canvas.ownerDocument.defaultView!.devicePixelRatio || 1);
  const pixels = fitPhoto({ width: image.naturalWidth, height: image.naturalHeight }, size.width * dpr, size.height * dpr);
  canvas.width = pixels.width; canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  try {
    ctx.drawImage(image, 0, 0, pixels.width, pixels.height);
    return true;
  } catch { return false; }
}

export class MarginPhotos {
  boxes: Box[] = [];
  private photos: Photo[] = [];
  private body?: HTMLElement;
  private dirty = true;
  private fitKey = '';
  private boxKey = '';
  private viewer?: Modal;
  private buttons: HTMLElement;
  constructor(private app: App, private layer: NativeScrollLayer) {
    this.buttons = layer.canvas.createDiv({ cls: 'margin-link-photos' });
  }

  invalidate(image?: HTMLImageElement): void {
    this.dirty = true;
    if (image) {
      const photo = this.photos.find(p => p.image === image);
      if (photo) photo.painted = undefined;
    }
  }

  private collect(body: HTMLElement): boolean {
    const previous = new Map(this.photos.map(photo => [photo.image, photo]));
    const next: Photo[] = [];
    let firstSide: Side | undefined;
    for (const image of body.querySelectorAll<HTMLImageElement>('img[src]')) {
      const embed = image.closest<HTMLElement>('.image-embed');
      if (image.closest(excluded) || (!embed && image.parentElement !== body && !image.closest('.cm-line, p, li, td, th, h1, h2, h3, h4, h5, h6'))) continue;
      const frame = embed ?? image;
      const old = previous.get(image);
      if (old?.frame === frame) {
        // Keep a shared row on its side when the host mounts earlier images.
        firstSide ??= next.length % 2 ? (old.preferred === 'right' ? 'left' : 'right') : old.preferred;
        next.push(old); previous.delete(image);
      } else next.push({ image, frame, preferred: 'right' });
    }
    let side = firstSide ?? 'right';
    for (const photo of next) { photo.preferred = side; side = side === 'right' ? 'left' : 'right'; }
    for (const photo of previous.values()) this.release(photo);
    this.photos = next; this.body = body; this.dirty = false;
    return previous.size > 0;
  }

  private restore(photo: Photo): void {
    photo.frame.classList.remove(sourceClass, compactClass);
    if (photo.compactWidth !== undefined) photo.frame.style.removeProperty('--margin-link-photo-width');
    photo.compactWidth = undefined;
  }

  private release(photo: Photo): void {
    this.restore(photo); photo.thumbnail?.remove();
    if (photo.reservedHeight !== undefined) {
      photo.frame.classList.remove(rowClass); photo.frame.style.removeProperty('--margin-link-photo-space');
    }
    photo.reservedHeight = undefined;
  }

  private compact(photo: Photo, width: number): boolean {
    photo.thumbnail?.remove();
    if (photo.compactWidth === width && photo.frame.classList.contains(compactClass)) return false;
    photo.frame.classList.remove(sourceClass);
    photo.frame.style.setProperty('--margin-link-photo-width', width + 'px');
    photo.compactWidth = width; photo.frame.classList.add(compactClass);
    return true;
  }

  private thumbnail(photo: Photo, size: PhotoSize): HTMLButtonElement | undefined {
    const image = photo.image, doc = image.ownerDocument;
    if (!photo.thumbnail) {
      const button = doc.createElement('button');
      button.type = 'button'; button.className = 'margin-link-photo';
      button.appendChild(doc.createElement('canvas')).setAttribute('aria-hidden', 'true');
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', event => {
        if (!photo.frame.isConnected) return;
        const link = photo.frame.closest<HTMLAnchorElement>('a[href], a[data-href]');
        if (link) link.dispatchEvent(new MouseEvent('click', event));
        else this.open(photo);
      });
      photo.thumbnail = button;
    }
    const key = JSON.stringify([image.currentSrc, size.width, size.height, doc.defaultView!.devicePixelRatio]);
    if (photo.painted !== key) {
      if (!paint(photo.thumbnail.firstElementChild as HTMLCanvasElement, image, size)) return;
      photo.painted = key;
    }
    const label = labelOf(photo);
    if (photo.thumbnail.title !== label) {
      photo.thumbnail.title = label;
      photo.thumbnail.setAttribute('aria-label', (photo.frame.closest('a') ? '打开链接：' : '查看照片：') + label);
    }
    return photo.thumbnail;
  }

  private open(photo: Photo): void {
    this.viewer?.close();
    const modal = new Modal(this.app), doc = modal.contentEl.ownerDocument;
    modal.modalEl.classList.add('margin-link-photo-viewer');
    modal.setTitle(labelOf(photo));
    const canvas = doc.createElement('canvas');
    const win = doc.defaultView!;
    const size = fitPhoto({ width: photo.image.naturalWidth, height: photo.image.naturalHeight },
      Math.max(1, win.innerWidth - 96), Math.max(1, win.innerHeight * 0.72));
    if (!paint(canvas, photo.image, size)) return;
    canvas.style.width = size.width + 'px';
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', labelOf(photo));
    modal.contentEl.appendChild(canvas);
    const edit = photo.frame.querySelector<HTMLElement>('.edit-block-button');
    if (edit) {
      const button = modal.contentEl.createEl('button', { text: '编辑图片标记', cls: 'margin-link-photo-edit' });
      button.addEventListener('click', () => { modal.close(); if (edit.isConnected) edit.click(); });
    }
    modal.onClose = () => { modal.contentEl.empty(); this.viewer = undefined; };
    this.viewer = modal; modal.open();
  }

  update(body: HTMLElement, input: LayoutInput, hostTop: number, scrollTop: number, cards: readonly LayoutRect[], sourceChanged: boolean) {
    let flowChanged = (this.dirty || this.body !== body) && this.collect(body);
    const prefs = input.preferences!, mode = prefs.photoPlacement;
    const bands = { left: lane(input, 'left'), right: lane(input, 'right') };
    const columns = Object.values(bands).filter(b => b.right - b.left >= MIN_PHOTO_LANE).length;
    const fitKey = [mode, prefs.photoSize, this.photos.length, input.height, bands.left.right, bands.left.left, bands.right.right, bands.right.left].join(':');
    const ready: { photo: Photo; size: PhotoSize; button: HTMLButtonElement }[] = [];
    for (const photo of this.photos) {
      const { image, frame } = photo;
      if ((sourceChanged || fitKey !== this.fitKey) && photo.reservedHeight !== undefined) {
        photo.reservedHeight = undefined; frame.classList.remove(rowClass); frame.style.removeProperty('--margin-link-photo-space'); flowChanged = true;
      }
      if (!image.complete || !image.naturalWidth || !image.naturalHeight) {
        if (frame.classList.contains(sourceClass) || frame.classList.contains(compactClass)) {
          this.release(photo); photo.painted = undefined; flowChanged = true;
        }
        continue;
      }
      const limit = (attr: string) => {
        const value = Number(image.getAttribute(attr) ?? frame.getAttribute(attr));
        return value > 0 ? Math.min(value, prefs.photoSize) : prefs.photoSize;
      };
      const size = fitPhoto({ width: image.naturalWidth, height: image.naturalHeight }, limit('width'), limit('height'));
      const button = columns ? this.thumbnail(photo, size) : undefined;
      if (!button) { flowChanged = this.compact(photo, size.width) || flowChanged; continue; }
      if (photo.reservedHeight === undefined && !frame.classList.contains(sourceClass)) {
        this.restore(photo); frame.classList.add(sourceClass); flowChanged = true;
      }
      ready.push({ photo, size, button });
    }
    this.fitKey = fitKey;
    const boxes: Box[] = [];
    if (ready.length && mode !== 'inline') {
      const occupied = cards.map(card => ({ ...card, y: card.y + scrollTop }));
      const clip = this.layer.element.getBoundingClientRect(), origin = hostTop - scrollTop;
      const bounds = { top: clip.top - origin, bottom: clip.bottom - origin };
      // Read after collapsing all native frames so adjacent photos share the
      // same text layout. Both the cards and the bounds use document coordinates.
      const anchors = ready.map(({ photo }) => photo.frame.getBoundingClientRect());
      let previous: HTMLButtonElement | undefined;
      ready.forEach(({ photo, size, button }, index) => {
        const anchor = anchors[index];
        if (!anchor.width || !anchor.height) { button.remove(); return; }
        const p = placePhoto(size, anchor.top - origin, bands, bounds, mode, photo.preferred, occupied);
        if (!p) {
          // A dense run of embeds may all share one text line. Reserve a
          // stable row so its gutter can grow even after the pixels move.
          const full = size.height + CARD_GAP;
          const height = photo.reservedHeight === undefined && mode === 'balanced' ? Math.ceil(full / columns) : full;
          if (photo.reservedHeight !== height) {
            photo.reservedHeight = height; photo.frame.classList.add(rowClass);
            photo.frame.style.setProperty('--margin-link-photo-space', height + 'px'); flowChanged = true;
          }
          flowChanged = this.compact(photo, size.width) || flowChanged; return;
        }
        if (photo.reservedHeight !== undefined && photo.frame.classList.contains(compactClass)) {
          this.restore(photo); photo.frame.classList.add(sourceClass); flowChanged = true;
        }
        occupied.push(p); boxes.push({ left: p.x, right: p.x + p.width, top: p.y, bottom: p.y + p.height });
        const style = [p.x, p.y, p.width, p.height].join(':');
        if (photo.placementStyle !== style) {
          button.style.transform = `translate(${p.x}px, ${p.y}px)`;
          button.style.width = p.width + 'px'; button.style.height = p.height + 'px';
          photo.placementStyle = style;
        }
        const next = previous ? previous.nextElementSibling : this.buttons.firstElementChild;
        if (button !== next) this.buttons.insertBefore(button, next);
        previous = button;
      });
    }
    const key = JSON.stringify(boxes), moved = key !== this.boxKey;
    this.boxes = boxes; this.boxKey = key;
    return { flowChanged, moved };
  }

  clear(): void {
    for (const photo of this.photos) this.release(photo);
    this.buttons.remove();
    this.photos = []; this.boxes = []; this.body = undefined; this.dirty = true;
    this.viewer?.close();
  }
}
