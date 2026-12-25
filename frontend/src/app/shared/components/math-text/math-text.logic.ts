import katex from 'katex';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// \( inline \)  and  \[ display \]
const MATH = /(\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;

/**
 * Turns question text into HTML. Everything outside \( \) and \[ \] is escaped as plain text; the math is rendered by KaTeX with
 * trust off and a size limit, so neither the text nor the formulas can inject markup or scripts. A formula KaTeX cannot read is shown
 * as its source text instead of breaking the screen. Text with no math (or with an unbalanced delimiter) simply comes out escaped.
 */
export function renderMath(text: string | null | undefined): string {
  if (!text) return '';
  return text.split(MATH).map((part, i) => {
    if (i % 2 === 0) return escapeHtml(part);
    const display = part.startsWith('\\[');
    const source = part.slice(2, -2).trim();
    try {
      return katex.renderToString(source, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 1000, maxSize: 20, output: 'htmlAndMathml' });
    } catch {
      return escapeHtml(part);
    }
  }).join('');
}
