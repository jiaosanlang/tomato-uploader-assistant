export function bookProgressKey(cfg) {
  const url = new URL(cfg.uploadUrl);
  const id = url.pathname.match(/^\/main\/writer\/chapter-manage\/(\d+)(?:&|\/|$)/)?.[1]
    || url.pathname.match(/^\/main\/writer\/(\d+)\/publish(?:\/|$)/)?.[1];
  if (!['fanqienovel.com', 'writer.fanqienovel.com'].includes(url.hostname) || !id) {
    throw new Error('无法识别作品 ID，请填写该作品的番茄章节管理页或编辑页网址。');
  }
  return `fanqie:${id}`;
}

export function getBookProgress(root, cfg) {
  const key = bookProgressKey(cfg);
  root.books ||= {};
  root.books[key] ||= { completedChapters: [], skippedChapters: [], log: [] };
  // Unscoped legacy records remain archived at the root, never applied to a book.
  return root.books[key];
}

export function markScheduleProgress(schedule, progress) {
  const completed = new Set((progress.completedChapters || []).map(Number));
  const skipped = new Set((progress.skippedChapters || []).map(Number));
  return schedule.map((item) => {
    const digits = item.title.match(/^第\s*([0-9０-９]+)\s*[章节回]/)?.[1];
    const number = digits ? Number(digits.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))) : null;
    return { ...item, status: skipped.has(number) ? 'skipped' : completed.has(number) ? 'completed' : 'pending' };
  });
}
