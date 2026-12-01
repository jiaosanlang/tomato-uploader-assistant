import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { computeSchedule } from '../schedule.js';
import { UploadEngine } from '../engine.mjs';

const book = { volumes: [{ name: '第一卷', chapters: [1, 2, 3, 4].map((n) => ({ title: `第${n}章 测试`, chars: 2000 })) }] };
const direct = computeSchedule(book, { startChapter: 2, dailyChapterLimit: 1 });
assert.deepEqual(direct.map((c) => c.chapterIndex), [1, 2, 3]);
assert.equal(new Set(direct.map((c) => c.date)).size, 1);
assert.ok(direct.every((c) => c.publishMode === 'immediate' && c.time === ''));
const scheduled = computeSchedule(book, { publishMode: 'scheduled', startChapter: 2, dailyChapterLimit: 1, dailyWordLimit: 10000, startDate: '2030-01-01', dailyPublishTime: '07:00' });
assert.deepEqual(scheduled.map((c) => c.date), ['2030-01-01', '2030-01-02', '2030-01-03']);

// Isolated Chrome page; every HTTP request is handled locally by Playwright.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  let submissions = 0;
  await page.route('**/*', async (route) => {
    if (route.request().method() === 'POST') {
      submissions++;
      assert.equal(route.request().postData(), 'no');
      await new Promise((resolve) => setTimeout(resolve, 16000));
    }
    await route.fulfill({ contentType: 'application/json', body: '{"success":true}' });
  });
  await page.goto('http://publish-test.local/');
  const engine = new UploadEngine();
  const fixture = (extra = '') => `<div role="dialog"><h2>发布设置</h2>
    <div>是否使用AI <label><input type="radio" name="ai" value="yes" checked>是</label>
    <label><input type="radio" name="ai" value="no">否</label></div>
    ${extra}<button>取消</button>
    <button onclick="fetch('/chapter/submit',{method:'POST',body:document.querySelector('[name=ai]:checked').value}).then(()=>setTimeout(()=>this.parentElement.remove(), 5000))">确认提交</button>
  </div>`;
  await page.setContent(fixture());
  assert.equal((await engine.configurePublishDialog(page, direct[0], { confirmPublish: false })).publishMode, 'immediate');
  assert.ok(await page.getByRole('radio', { name: '否' }).isChecked());
  await page.setContent('<button class="publish-button" disabled>下一步</button>');
  await page.evaluate((html) => {
    const next = document.querySelector('button.publish-button');
    next.addEventListener('click', () => setTimeout(() => { document.body.innerHTML = html; }, 500));
    setTimeout(() => { next.disabled = false; }, 1400);
  }, fixture());
  await engine.clickPublishNext(page);
  assert.equal((await engine.configurePublishDialog(page, direct[0])).submissionAccepted, true);
  assert.equal(submissions, 1);
  await page.setContent(fixture('<div><span>定时发布</span><button class="arco-switch arco-switch-checked" role="switch" aria-checked="true" onclick="this.classList.remove(\'arco-switch-checked\');this.setAttribute(\'aria-checked\',\'false\')">开关</button></div>'));
  await engine.configurePublishDialog(page, direct[0], { confirmPublish: false });
  assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'false');
  await page.setContent(fixture('<input type="date" value="2030-01-01">'));
  await assert.rejects(engine.configurePublishDialog(page, direct[0], { confirmPublish: false }), /仍显示定时输入框/);
  await page.setContent(fixture());
  await assert.rejects(engine.configurePublishDialog(page, scheduled[0], { confirmPublish: false }), /没有识别到定时/);
  await page.setContent(fixture('<input type="date"><input type="time">'));
  // Date-picker navigation is unchanged; isolate its adapter for this mode regression.
  engine.setDatePickerValue = async (_page, input, value) => input.fill(value);
  engine.setInputValue = async (input, value) => input.fill(value);
  const configured = await engine.configurePublishDialog(page, scheduled[0], { confirmPublish: false });
  assert.ok(await page.getByRole('radio', { name: '否' }).isChecked());
  assert.equal(configured.date, '2030-01-01');
  assert.equal(configured.time, '07:00');

  await page.setContent(await fs.readFile(new URL('../extension/sidepanel.html', import.meta.url), 'utf8'));
  await page.evaluate(() => { window.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } }; });
  await page.addScriptTag({ content: await fs.readFile(new URL('../extension/sidepanel.js', import.meta.url), 'utf8') });
  assert.equal(await page.locator('#publishMode').inputValue(), 'immediate');
  assert.equal(await page.locator('#startDate').isVisible(), false);
  await page.evaluate(() => { state.chapters = [1, 2, 3, 4].map((number) => ({ number, title: `第${number}章`, chars: 2000 })); });
  await page.locator('#scheduleButton').evaluate((button) => button.click());
  assert.equal(await page.evaluate(() => new Set(state.schedule.map((c) => c.date)).size), 1);
  assert.equal(await page.locator('#nextButton').isDisabled(), false);
  await page.selectOption('#publishMode', 'scheduled');
  assert.equal(await page.locator('#startDate').isVisible(), true);
  assert.equal(await page.evaluate(() => new Set(state.schedule.map((c) => c.date)).size), 2);
  assert.equal(await page.evaluate(() => cleanChapterTitle('第62章_借粮的人')), '第62章 借粮的人');
  await page.setContent('<input class="serial-input"><input placeholder="请输入标题"><textarea></textarea>');
  await page.evaluate(() => { window.chrome.runtime = { onMessage: { addListener: (fn) => { window.receive = fn; } } }; });
  await page.addScriptTag({ content: await fs.readFile(new URL('../extension/content.js', import.meta.url), 'utf8') });
  const result = await page.evaluate(() => {
    let result;
    window.receive({ type: 'fill-chapter', chapter: { number: 62, title: '第62章_借粮的人', content: '测试正文' } }, {}, (value) => { result = value; });
    return result;
  });
  assert.equal(result.title, '借粮的人');
  assert.ok(browser.isConnected());
  console.log('PASS: direct submission, scheduling, start chapter filtering, dialog safeguards, sidepanel modes; Chrome remains alive.');
} finally {
  await browser.close();
}
