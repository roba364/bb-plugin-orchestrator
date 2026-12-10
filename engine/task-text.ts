export const TASK_TEXT_LIMIT = 8000;

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function clipTaskText(text: string, limit: number = TASK_TEXT_LIMIT): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  const half = Math.floor(limit / 2);
  let headEnd = half;
  if (isHigh(text.charCodeAt(headEnd - 1))) headEnd -= 1;
  let tailStart = text.length - half;
  if (isLow(text.charCodeAt(tailStart))) tailStart += 1;
  const omitted = tailStart - headEnd;
  return {
    text: `${text.slice(0, headEnd)}\n[${omitted} characters omitted; read the full text with orch_get_task]\n${text.slice(tailStart)}`,
    truncated: true,
  };
}
