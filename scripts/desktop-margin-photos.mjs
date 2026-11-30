/* global app */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

// Run against a disposable vault created by launch-navigation-test.ps1.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9238');
try {
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await page.waitForFunction(() => window.app?.vault?.adapter);
  const vault = path.resolve(await page.evaluate(() => app.vault.adapter.getBasePath()));
  assert.equal(path.dirname(vault).toLowerCase(), path.resolve('test-vault/.v03-desktop').toLowerCase());
  assert.match(path.basename(vault), /^[a-f0-9]{32}$/);
  assert((await readFile(path.join(vault, '.obsidian/plugins/margin-link/main.js'))).equals(await readFile('dist/margin-link/main.js')));
  await page.waitForFunction(() => app.plugins.plugins['margin-link']?.layouts ||
    [...document.querySelectorAll('button')].some(b => /信任仓库作者并启用插件|Trust author and enable plugins/i.test(b.textContent)));
  const trust = page.getByRole('button', { name: /信任仓库作者并启用插件|Trust author and enable plugins/i });
  if (await trust.isVisible()) await trust.click();
  await page.waitForFunction(() => !!app.plugins.plugins['margin-link']?.layouts);
  await page.evaluate(() => app.setting?.close());
  await page.bringToFront();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const raster = async (width, height) => Buffer.from(await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#479894'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#eed0ac'; ctx.fillRect(w / 4, h / 4, w / 2, h / 2);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height]), 'base64');
  const landscape = await raster(800, 400), portrait = await raster(450, 900);
  let requests = 0;
  const remote = 'https://margin-photos.example.test/opaque?purpose=inline';
  await page.route('https://margin-photos.example.test/**', route => {
    if (route.request().url() === remote) {
      requests++; return route.fulfill({ contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: landscape });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  const file = await page.evaluate(async ({ image, remote }) => {
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
    const prefix = 'Photo-' + Date.now();
    await app.vault.createFolder(prefix);
    await app.vault.createBinary(prefix + '/portrait.png', Uint8Array.from(image).buffer);
    const source = ['# Photo layout', '', 'Before the photo [[Target]].', '',
      '![Plum blossom](' + remote + ')', '', 'A portrait follows.', '',
      'Before ![[' + prefix + '/portrait.png|Portrait]] after.', '',
      '![Small portrait|36](' + prefix + '/portrait.png)', '',
      '![Unavailable](https://margin-photos.example.test/broken)', '',
      '`![code](' + remote + ')`', '', 'After the photo [[Docs/Target]].', '',
      ...Array.from({ length: 90 }, (_, i) => 'Paragraph ' + i + '.\n')].join('\n');
    return (await app.vault.create(prefix + '/Photo layout.md', source)).path;
  }, { image: [...portrait], remote });
  const original = await readFile(path.join(vault, file));
  const setMode = mode => page.evaluate(async ({ mode, file }) => {
    await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file, mode: mode === 'reading' ? 'preview' : 'source', source: mode === 'source' } });
    if (mode !== 'reading') app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 });
  }, { mode, file });
  const setPrefs = preferences => page.evaluate(async preferences => {
    const plugin = app.plugins.plugins['margin-link'];
    Object.assign(plugin.preferences, preferences); await plugin.savePreferences();
  }, preferences);
  const settled = () => page.waitForTimeout(240);
  const count = (selector, n) => page.waitForFunction(([selector, n]) =>
    app.workspace.activeLeaf.view.contentEl.querySelectorAll(selector).length === n, [selector, n], { timeout: 6000 });
  const inspect = async () => (await page.waitForFunction(() => {
    const view = app.workspace.activeLeaf.view, overlay = app.plugins.plugins['margin-link']?.overlays.get(view);
    if (!overlay?.layoutInput || overlay.path !== view.file?.path || overlay.mode !== view.getMode()) return false;
    const host = view.contentEl.getBoundingClientRect(), body = overlay.layoutInput.body;
    const rects = [...view.contentEl.querySelectorAll('.margin-link-photo, .margin-link-card-shell')].map(el => {
      const r = el.getBoundingClientRect();
      return { photo: el.matches('.margin-link-photo'), title: el.title, x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height,
        side: r.right <= host.x + body.left ? 'left' : r.x >= host.x + body.right ? 'right' : 'body' };
    });
    const photos = rects.filter(r => r.photo);
    const collision = photos.some(a => rects.some(b => a !== b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y));
    const anchors = [...view.contentEl.querySelectorAll('.margin-link-photo-source')];
    return { photos, collision, collapsed: anchors.every(el => el.getBoundingClientRect().width <= 1 && getComputedStyle(el).visibility === 'hidden'),
      brokenVisible: [...view.contentEl.querySelectorAll('img[src*="example.test/broken"]')].some(img => !img.closest('.margin-link-photo-source, .margin-link-photo-compact')) };
  })).jsonValue();
  await page.setViewportSize({ width: 1620, height: 920 });
  await setPrefs({ enabled: true, photoPlacement: 'balanced', photoSize: 144 });
  for (const mode of ['reading', 'live']) {
    await setMode(mode); await count('.margin-link-photo', 3); await settled();
    const { photos, collision, collapsed, brokenVisible } = await inspect();
    assert(!collision && collapsed && brokenVisible);
    assert.deepEqual([...new Set(photos.map(p => p.side))].sort(), ['left', 'right']);
    assert.deepEqual(photos.map(p => [p.w, p.h]), [[144, 72], [72, 144], [36, 72]]);
    const requestCount = requests;
    const blossom = page.locator('button.margin-link-photo[title="Plum blossom"]');
    // Trusting a fresh vault can open the host's community settings as a
    // second window. Activate the note before exercising its keyboard scope.
    await page.evaluate(() => app.setting?.close());
    await page.locator('.workspace-leaf.mod-active .margin-link-host').click({ position: { x: 10, y: 14 } });
    await blossom.focus(); await page.keyboard.press('Enter');
    await page.locator('.margin-link-photo-viewer canvas').waitFor();
    assert(await page.locator('.margin-link-photo-viewer canvas').evaluate(el => el.getBoundingClientRect().width > 144));
    await page.keyboard.press('Escape');
    for (const side of ['left', 'right']) {
      await setPrefs({ photoPlacement: side, photoSize: 208 }); await settled();
      const state = await inspect();
      assert(state.photos.every(photo => photo.side === side) && !state.collision);
      assert.equal(state.photos[0].w, 208);
    }
    assert.equal(requests, requestCount, 'changing size, side and opening the viewer must reuse the decoded photo');
    await setPrefs({ photoPlacement: 'balanced', photoSize: 144 });
    await page.setViewportSize({ width: 760, height: 920 }); await count('.margin-link-photo-compact', 3);
    await count('.margin-link-photo', 0);
    assert(await page.evaluate(() => [...app.workspace.activeLeaf.view.contentEl.querySelectorAll('.margin-link-photo-compact')].every(el => {
      const r = (el.matches('img') ? el : el.querySelector('img')).getBoundingClientRect();
      return r.width > 0 && r.height > 0 && Math.max(r.width, r.height) <= 144;
    })));
    await page.setViewportSize({ width: 1620, height: 920 }); await count('.margin-link-photo', 3);
    await page.evaluate(() => { app.plugins.plugins['margin-link'].overlays.get(app.workspace.activeLeaf.view).scroller.scrollTop = 3200; });
    await settled();
    assert(await page.evaluate(() => [...app.workspace.activeLeaf.view.contentEl.querySelectorAll('.margin-link-photo')].every(el => el.getBoundingClientRect().bottom < 0)));
    await page.evaluate(() => { app.plugins.plugins['margin-link'].overlays.get(app.workspace.activeLeaf.view).scroller.scrollTop = 0; });
    await count('.margin-link-photo', 3); await settled();
    const restored = (await inspect()).photos;
    assert.deepEqual(restored.map(p => p.side), photos.map(p => p.side));
    await setPrefs({ photoPlacement: 'inline' }); await count('.margin-link-photo-source, .margin-link-photo-compact, .margin-link-photo', 0);
    assert(await page.evaluate(() => [...app.workspace.activeLeaf.view.contentEl.querySelectorAll('img')].some(i => i.alt === 'Plum blossom' && i.getBoundingClientRect().width > 144)));
    await setPrefs({ photoPlacement: 'balanced' }); await count('.margin-link-photo', 3);
    await settled();
    const beforeBack = (await inspect()).photos;
    const point = await page.evaluate(() => {
      const overlay = app.plugins.plugins['margin-link'].overlays.get(app.workspace.activeLeaf.view);
      const card = [...overlay.cards.values()].find(c => c.anchor.occurrence.target === 'Target');
      const r = card.button.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    await page.waitForFunction(file => app.workspace.activeLeaf.view.file?.path === 'Target.md' &&
      app.workspace.activeLeaf.history.backHistory.at(-1)?.state.state.file === file, file);
    await page.evaluate(() => app.commands.executeCommandById('app:go-back'));
    await count('.margin-link-photo', 3); await settled();
    const afterBack = (await inspect()).photos;
    for (const [i, photo] of beforeBack.entries()) {
      assert.equal(photo.title, afterBack[i].title);
      assert(Math.abs(photo.x - afterBack[i].x) <= 1 && Math.abs(photo.y - afterBack[i].y) <= 1);
    }
    console.log(mode + ': both gutters, aspect ratios, authored width, viewer, cards, narrow fallback, scroll and native restoration passed');
  }
  await setMode('source'); await count('.margin-link-photo-source, .margin-link-photo-compact, .margin-link-photo', 0);
  assert(await page.evaluate(() => app.workspace.activeLeaf.view.contentEl.querySelector('.cm-content').innerText.includes('purpose=inline')));
  await setMode('live'); await count('.margin-link-photo', 3);
  const hasNativeEdit = await page.evaluate(() => !!app.workspace.activeLeaf.view.contentEl.querySelector('.margin-link-photo-source .edit-block-button'));
  if (hasNativeEdit) {
    await page.locator('button.margin-link-photo[title="Plum blossom"]').click();
    await page.getByRole('button', { name: '编辑图片标记' }).click();
    await page.waitForFunction(() => app.workspace.activeLeaf.view.contentEl.querySelector('.cm-active')?.innerText.includes('purpose=inline'));
  }
  // Edit the actual embed, then undo through the editor. The view follows
  // the latest document even when two embeds use the same attachment.
  await page.evaluate(() => {
    const editor = app.workspace.activeLeaf.view.editor;
    editor.replaceRange('', { line: 10, ch: 0 }, { line: 10, ch: editor.getLine(10).length });
    editor.setCursor({ line: 0, ch: 0 });
  });
  await count('.margin-link-photo', 2);
  await page.evaluate(() => app.workspace.activeLeaf.view.editor.undo());
  await count('.margin-link-photo', 3);
  await page.waitForFunction(text => app.workspace.activeLeaf.view.editor.getValue() === text, original.toString('utf8'));
  await page.evaluate(() => app.workspace.activeLeaf.view.save());
  assert((await readFile(path.join(vault, file))).equals(original));
  await setMode('reading'); await count('.margin-link-photo', 3);
  await page.evaluate(() => app.plugins.plugins['margin-link'].openSettingsPanel());
  const panel = page.locator('.margin-link-settings-view');
  const placement = panel.locator('[data-margin-key="photoPlacement"] select:not(.is-measuring)');
  const size = panel.locator('[data-margin-key="photoSize"] input[type="range"]');
  await placement.selectOption('inline'); assert(await size.isDisabled());
  await placement.selectOption('left'); await size.focus(); await page.keyboard.press('Home');
  await page.waitForFunction(async () => {
    const data = await app.plugins.plugins['margin-link'].loadData();
    return data.preferences.photoPlacement === 'left' && data.preferences.photoSize === 80;
  });
  await page.evaluate(() => {
    for (const leaf of app.workspace.getLeavesOfType('margin-link-settings')) leaf.detach();
    app.workspace.rightSplit.collapse();
    app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('markdown')[0]);
  });
  await page.setViewportSize({ width: 2400, height: 920 });
  const split = await page.evaluate(async file => {
    const leaf = app.workspace.getLeaf('split', 'vertical');
    await leaf.setViewState({ type: 'markdown', state: { file, mode: 'source', source: true } });
    return leaf.id;
  }, file);
  await page.waitForFunction(id => {
    const leaves = app.workspace.getLeavesOfType('markdown');
    return leaves.find(l => l.id !== id)?.view.contentEl.querySelectorAll('.margin-link-photo').length === 3 &&
      leaves.find(l => l.id === id)?.view.contentEl.querySelector('.cm-content')?.innerText.includes('purpose=inline');
  }, split);
  assert.equal(await page.evaluate(id => app.workspace.getLeavesOfType('markdown').find(l => l.id === id).view.contentEl.querySelectorAll('.margin-link-photo, .margin-link-photo-source').length, split), 0);
  await page.evaluate(id => app.workspace.getLeavesOfType('markdown').find(l => l.id === id).detach(), split);
  await setPrefs({ photoPlacement: 'balanced', photoSize: 240 });
  await page.evaluate(async file => {
    const folder = file.slice(0, file.lastIndexOf('/'));
    const dense = await app.vault.create(folder + '/Dense.md', Array.from({ length: 18 }, (_, i) => `![P${i}](portrait.png)`).join(' '));
    await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: dense.path, mode: 'preview' } });
  }, file);
  await count('.margin-link-photo, .margin-link-photo-compact', 18);
  await count('.margin-link-photo', 18);
  await settled();
  const dense = await inspect();
  assert(dense.photos.length === 18 && !dense.collision && dense.collapsed);
  await settled(); assert.deepEqual((await inspect()).photos, dense.photos);
  await setMode('reading'); await count('.margin-link-photo', 3);
  await page.evaluate(() => app.plugins.disablePlugin('margin-link'));
  await count('.margin-link-photo, .margin-link-photo-source, .margin-link-photo-compact, .margin-link-photo-viewer', 0);
  assert((await readFile(path.join(vault, file))).equals(original));
  assert.deepEqual(errors, []);
  console.log('Source editing, undo, split panes, settings, unload, unchanged Markdown and zero page errors verified in ' + await page.title());
} finally { await browser.close(); }
