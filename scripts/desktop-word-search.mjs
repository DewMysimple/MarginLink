/* global app */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

// Use launch-navigation-test.ps1 to start a new isolated vault on this port.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9238');
try {
  const page = browser.contexts().flatMap(context => context.pages()).find(p => p.url().startsWith('app://obsidian.md/'));
  await page.waitForFunction(() => window.app?.vault?.adapter);
  const vault = path.resolve(await page.evaluate(() => app.vault.adapter.getBasePath()));
  assert.equal(path.dirname(vault).toLowerCase(), path.resolve('test-vault/.v03-desktop').toLowerCase());
  assert.match(path.basename(vault), /^[a-f0-9]{32}$/);
  assert((await readFile(path.join(vault, '.obsidian/plugins/margin-link/main.js'))).equals(await readFile('dist/margin-link/main.js')));
  await page.waitForFunction(() => app.plugins.plugins['margin-link'] ||
    [...document.querySelectorAll('button')].some(b => /信任仓库作者并启用插件|Trust author and enable plugins/i.test(b.textContent)));
  const trust = page.getByRole('button', { name: /信任仓库作者并启用插件|Trust author and enable plugins/i });
  if (await trust.isVisible()) {
    await trust.click();
    // Both supported desktop versions open Community plugins after trust.
    await page.waitForFunction(() => app.setting.contentEl?.isConnected);
  }
  await page.waitForFunction(() => app.plugins.plugins['margin-link']?.selection);
  await page.evaluate(() => app.setting.close());
  await page.bringToFront();
  await page.setViewportSize({ width: 1440, height: 880 });
  const errors = [];
  const observe = p => p.on('pageerror', error => errors.push(String(error)));
  for (const context of browser.contexts()) {
    context.pages().forEach(observe);
    context.on('page', observe);
  }

  const original = ['# Build vocabulary', '', 'An automated build starts automatically after every change.', '',
    'Automatic checks make running the tests repeatable.', '',
    'Keep `automatically`, [[Navigation|automatically]] and #automatically as written.', '',
    '中文词汇可以用相同的入口检索。'].join('\n');
  const { folder, source } = await page.evaluate(async original => {
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
    const root = '详细分析', folder = root + '/Vocabulary';
    for (const directory of [root, folder]) {
      if (!app.vault.getFolderByPath(directory)) await app.vault.createFolder(directory);
    }
    for (const name of ['automated', 'automatically', 'automatic', 'automating', 'automotive', 'running', 'run', 'C++', '中文词汇']) {
      const path = folder + '/' + name + '.html';
      if (!app.vault.getFileByPath(path)) await app.vault.create(path, '<p>Vocabulary entry</p>');
    }
    const source = root + '/Build vocabulary.md', existing = app.vault.getFileByPath(source);
    if (!existing) await app.vault.create(source, original);
    else if (await app.vault.read(existing) !== original) throw new Error('The search fixture has changed. Start a fresh isolated vault.');
    return { folder, source };
  }, original);
  let dialog, picker, input, shortcut, rows;
  const filenames = () => rows.evaluateAll(items => items.map(el => el.firstChild.textContent));
  const text = () => page.evaluate(() => app.workspace.activeLeaf.view.editor.getValue());
  const findDialog = async () => {
    // After trusting a fresh vault the host can own the next Modal in its
    // detached settings window. Exercise the actual controls in either window.
    await page.waitForFunction(() => app.plugins.plugins['margin-link'].selection.picker?.contentEl.isConnected);
    const windows = browser.contexts().flatMap(context => context.pages());
    const visible = await Promise.all(windows.map(p => p.locator('.margin-link-file-picker').isVisible()));
    dialog = windows[visible.indexOf(true)];
    assert(dialog, 'The native file picker must be visible');
    picker = dialog.locator('.margin-link-file-picker');
    input = picker.getByRole('searchbox', { name: '搜索已有文件' });
    shortcut = picker.getByRole('button', { name: '搜索本词', exact: true });
    rows = picker.locator('.suggestion-item');
    await input.waitFor();
    assert.equal(await input.inputValue(), '');
    assert(await input.evaluate(el => el === el.ownerDocument.activeElement));
  };
  const select = async (term, sourceMode, useHandle) => {
    await page.evaluate(async ({ source, sourceMode }) => {
      const leaf = app.workspace.getLeaf(false);
      await leaf.setViewState({ type: 'markdown', state: { file: source, mode: 'source', source: sourceMode } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }, { source, sourceMode });
    await page.locator('.workspace-leaf.mod-active .cm-content').click();
    await page.evaluate(term => {
      const editor = app.workspace.activeLeaf.view.editor;
      const at = editor.getValue().indexOf(term);
      if (at < 0) throw new Error('Missing selected term: ' + term);
      editor.setSelection(editor.offsetToPos(at), editor.offsetToPos(at + term.length));
      editor.focus();
    }, term);
    if (useHandle) await page.locator('.margin-link-handle:visible').click();
    else assert(await page.evaluate(() => app.commands.executeCommandById('margin-link:link-selection')));
    await findDialog();
  };

  await select('automated', false, true);
  await shortcut.click();
  assert.equal(await input.inputValue(), 'automated');
  assert(await input.evaluate(el => el === el.ownerDocument.activeElement));
  const ranked = await filenames();
  const exact = folder + '/automated.html', variant = folder + '/automatically.html';
  assert.equal(ranked[0], exact);
  const relatedIndex = ranked.indexOf(variant);
  assert(relatedIndex > 0);
  assert(await rows.nth(relatedIndex).getByText('相关词形', { exact: true }).isVisible());
  assert(!ranked.includes(folder + '/automotive.html'));
  assert.equal(await text(), original);
  if (process.argv.includes('--capture')) {
    const modal = dialog.locator('.modal').filter({ has: picker });
    await dialog.mouse.move(10, 10);
    await modal.screenshot({ path: 'artifacts/word-search-0.4.1.png' });
  }
  await input.fill('running');
  assert.deepEqual((await filenames()).slice(0, 2), [folder + '/running.html', folder + '/run.html']);
  await input.fill('C++');
  assert.equal((await filenames())[0], folder + '/C++.html');
  await picker.getByRole('button', { name: '新建文件', exact: true }).click();
  await picker.getByRole('button', { name: '已有文件', exact: true }).click();
  assert.equal(await input.inputValue(), 'C++');
  await input.press('Tab'); assert(await shortcut.evaluate(el => el === el.ownerDocument.activeElement));
  await shortcut.press('Enter'); assert.deepEqual(await filenames(), ranked);
  for (let i = 0; i < relatedIndex; i++) await input.press('ArrowDown');
  await input.press('Enter'); await picker.waitFor({ state: 'hidden' });
  assert.equal(await text(), original.replace('automated', `[[${variant}|automated]]`));
  await page.keyboard.press('Control+z'); assert.equal(await text(), original);

  await select('automated', true, false);
  await shortcut.click();
  await picker.getByRole('button', { name: '全文检索并链接' }).click();
  const forms = picker.getByRole('checkbox', { name: '包含英文词形' });
  const marks = picker.locator('.margin-link-selection-match mark');
  assert(!(await forms.isChecked()));
  assert.deepEqual(await marks.allTextContents(), ['automated']);
  await forms.check();
  assert.deepEqual(await marks.allTextContents(), ['automated', 'automatically', 'Automatic']);
  const caseSensitive = picker.getByRole('checkbox', { name: '区分大小写' });
  await caseSensitive.check(); assert(await forms.isDisabled());
  assert.deepEqual(await marks.allTextContents(), ['automated']);
  await caseSensitive.uncheck(); await forms.check();
  const adjective = picker.locator('.margin-link-selection-match').filter({ has: dialog.locator('mark', { hasText: /^Automatic$/ }) });
  await adjective.getByRole('checkbox').uncheck();
  await picker.getByRole('button', { name: '确认链接范围' }).click();
  assert.equal(await input.inputValue(), 'automated');
  assert(await picker.getByText('链接范围：已确认 2 处', { exact: true }).isVisible());
  assert.equal(await text(), original);
  await input.press('Enter'); await picker.waitFor({ state: 'hidden' });
  const expected = original.replace('automated build starts automatically', `[[${exact}|automated]] build starts [[${exact}|automatically]]`);
  assert.equal(await text(), expected);
  await page.keyboard.press('Control+z'); assert.equal(await text(), original);
  await page.keyboard.press('Control+Shift+z'); assert.equal(await text(), expected);
  await page.keyboard.press('Control+z'); assert.equal(await text(), original);

  await select('中文词汇', false, false);
  await dialog.setViewportSize({ width: 440, height: 740 });
  const inside = await shortcut.evaluate(button => {
    const modal = button.closest('.modal').getBoundingClientRect(), b = button.getBoundingClientRect();
    const field = button.parentElement.querySelector('input').getBoundingClientRect();
    return field.width > 40 && field.left >= modal.left && field.right <= b.left && b.right <= Math.min(modal.right, innerWidth);
  });
  assert(inside);
  await shortcut.click(); assert.equal((await filenames())[0], folder + '/中文词汇.html');
  await input.fill('zzzzzzzz'); assert(await picker.getByText('未找到文件', { exact: true }).isVisible());
  await input.press('Escape'); await picker.waitFor({ state: 'hidden' });
  assert.equal(await text(), original);
  await dialog.setViewportSize({ width: 1440, height: 880 });
  await page.evaluate(async source => {
    const leaf = app.workspace.activeLeaf;
    await leaf.view.save();
    await leaf.setViewState({ type: 'markdown', state: { file: source, mode: 'preview' } });
  }, source);
  const card = page.getByRole('button', { name: /Navigation\.md · Markdown/ });
  await card.click({ button: 'right' });
  await page.getByText('重新链接文件…', { exact: true }).click(); await findDialog();
  await shortcut.click();
  assert.equal(await input.inputValue(), 'automatically');
  assert.equal((await filenames())[0], variant);
  assert((await filenames()).includes(exact));
  await input.press('Escape'); await picker.waitFor({ state: 'hidden' });
  assert.equal(await readFile(path.join(vault, source), 'utf8'), original);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ host: await page.title(), query: 'automated', ranked, pageErrors: errors.length }));
} finally {
  await browser.close();
}
