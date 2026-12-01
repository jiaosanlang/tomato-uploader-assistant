import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { UploadEngine } from '../engine.mjs';

// All pages are fixtures: never visit or submit to a real author account.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const scenario of ['manager', 'draft-box', 'manager-no-type', 'popup', 'slow-popup', 'slow-same-tab', 'editor', 'draft-editor', 'ai-prompt', 'ai-prompt-with-body', 'ai-prompt-with-title', 'occupied', 'wrong-book']) {
    const context = await browser.newContext();
    try {
      const visited = [];
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        const pathname = url.pathname;
        visited.push(url.href);
        let html;
        if (pathname.includes('/chapter-manage/')) {
          const target = `/main/writer/${scenario === 'wrong-book' ? '999' : '123'}/publish/new-chapter`;
          let open = `location.href='${target}'`;
          if (scenario === 'popup') open = `window.open('${target}')`;
          if (scenario === 'slow-popup') open = `const tab=window.open('about:blank'); setTimeout(()=>tab.location.href='${target}', 6000)`;
          if (scenario === 'slow-same-tab') open = `location.href='/loading-editor';`;
          html = `<button onclick="${open}">新建章节</button>`;
          if (url.searchParams.get('type') !== '1') html = '<button>新建草稿</button><p>第1章 已有草稿，不能覆盖</p>';
        } else if (pathname === '/loading-editor') {
          html = `<input placeholder="请输入标题"><div class="ProseMirror" contenteditable="true">加载中</div>
            <script>setTimeout(() => location.href='/main/writer/123/publish/new-chapter', 6500)</script>`;
        } else {
          const old = pathname.endsWith('/old-chapter');
          const prompt = '开新书没思路？试试AI开书灵感，帮你生成大纲';
          const content = old ? '旧正文不得覆盖' : scenario.startsWith('ai-prompt')
            ? `${prompt}${scenario === 'ai-prompt-with-body' ? '\n这是不能覆盖的真实正文。' : ''}` : '';
          html = `<div class="publish-maintain-volume"><div class="font1"><span>测试书</span></div></div>
            <input placeholder="请输入标题" value="${old || scenario === 'occupied' || scenario === 'ai-prompt-with-title' ? '已有标题' : ''}">
            <input class="serial-input" value="56"><div class="ProseMirror" contenteditable="true">${content}</div>`;
        }
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      });
      const engine = new UploadEngine();
      const manager = 'http://chapter-test.local/main/writer/chapter-manage/123&测试书?type=1';
      const cfg = { uploadUrl: scenario === 'editor' || scenario === 'draft-editor'
        ? `http://chapter-test.local/main/writer/123/publish/old-chapter${scenario === 'draft-editor' ? '?enter_from=modifydraft' : ''}`
        : scenario === 'draft-box' ? manager.replace('type=1', 'type=2')
        : scenario === 'manager-no-type' ? manager.split('?')[0] : manager };
      if (['occupied', 'wrong-book', 'ai-prompt-with-body', 'ai-prompt-with-title'].includes(scenario)) {
        await assert.rejects(engine.openFreshChapterPage(context, cfg), /已停止以防覆盖/);
        if (scenario !== 'wrong-book') {
          assert.equal(context.pages().length, 1, 'Nonempty editor must remain open for inspection');
          if (scenario === 'ai-prompt-with-body') assert.match(await context.pages()[0].locator('.ProseMirror').innerText(), /不能覆盖的真实正文/);
        }
      } else {
        const page = await engine.openFreshChapterPage(context, cfg);
        assert.match(page.url(), /\/123\/publish\/new-chapter$/);
        assert.equal(await page.locator('input[placeholder="请输入标题"]').inputValue(), '');
        assert.match(engine.chapterManagerUrl, /chapter-manage\/123&/);
        assert.equal(new URL(engine.chapterManagerUrl).searchParams.get('type'), '1');
        assert.ok(visited.filter((url) => url.includes('/chapter-manage/')).every((url) => new URL(url).searchParams.get('type') === '1'));
        assert.ok(visited.some((url) => url.includes('/chapter-manage/')));
        assert.equal(context.pages().length, 1);
      }
      console.log(`PASS: ${scenario}`);
    } finally {
      await context.close();
    }
  }
  assert.ok(browser.isConnected());
} finally {
  await browser.close();
}
