import { describe, expect, it } from 'vitest';
import { renderMath } from './math-text.logic';

describe('renderMath', () => {
  it('renders inline math with KaTeX', () => {
    const html = renderMath(String.raw`The value of \(i^{25}\) is`);
    expect(html).toContain('katex');
    expect(html).toContain('The value of ');
  });
  it('renders display math', () => { expect(renderMath(String.raw`\[x^2+1\]`)).toContain('katex-display'); });
  it('escapes markup in plain text so it cannot run', () => {
    const html = renderMath('<img src=x onerror=alert(1)> & <script>alert(1)</script>');
    expect(html).not.toContain('<img'); expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img');
  });
  it('does not let a formula inject markup or links', () => {
    const html = renderMath(String.raw`\(\href{javascript:alert(1)}{x}\)`);
    expect(html).not.toContain('href="javascript');
    const html2 = renderMath(String.raw`\(<script>alert(1)</script>\)`);
    expect(html2).not.toContain('<script>');
  });
  it('shows unreadable formulas as text instead of throwing', () => {
    expect(() => renderMath(String.raw`\(\frac{1}{\)`)).not.toThrow();
  });
  it('leaves text without math, and unbalanced delimiters, as escaped text', () => {
    expect(renderMath('2 < 3')).toBe('2 &lt; 3');
    expect(renderMath(String.raw`broken \( x`)).toBe('broken \\( x');
    expect(renderMath(null)).toBe(''); expect(renderMath('')).toBe('');
  });
  it('renders every kind of formula used in the shipped dataset without KaTeX errors', async () => {
    const samples = [String.raw`\(\dfrac{1+i}{1-i}\)`, String.raw`\(\sqrt{a^2+b^2}\)`, String.raw`\(\Delta H^\circ\)`, String.raw`\(\mathrm{pH}=7\)`, String.raw`\(\begin{vmatrix}1&2\\3&4\end{vmatrix}\)`, String.raw`\(10^{-8}\,\text{M}\)`];
    for (const s of samples) expect(renderMath(s)).not.toContain('katex-error');
  });
});
