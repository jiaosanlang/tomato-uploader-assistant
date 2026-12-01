// Only remove filename separators immediately after the chapter prefix.
export function cleanChapterTitle(value) {
  return String(value || '').trim().replace(
    /^(第\s*[0-9０-９一二三四五六七八九十百千万零〇两]+\s*[章节回])\s*[_＿]+\s*/,
    '$1 ',
  );
}
