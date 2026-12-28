/**
 * @fileoverview Tests for the HTML of definition reports as markdown. Every expected text was written
 * from the source and the rules of CommonMark, tables and footnotes: a backslash stands wherever a
 * reader of markdown would otherwise take the source's own characters for syntax.
 * @module tests/services/metadata/html-to-markdown.test
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, htmlToPlainLines } from '@/services/metadata/html-to-markdown.js';
import { countWork } from '../../helpers/count-work.js';
import { readFixture } from '../../helpers/fixtures.js';

const IMAGE_NOTE = '[image in the source; see the PDF]';

const convert = (html: string): string => htmlToMarkdown(html).markdown;
const convertFixture = (name: string): string => convert(readFixture(`definitions/${name}`));

/** Lines of a test's expectation, so that indentation and blank lines can be seen. */
const lines = (...all: readonly string[]): string => all.join('\n');

describe('text and paragraphs', () => {
  it('returns plain words as written', () => {
    expect(convert('<p>Not applicable</p>')).toBe('Not applicable');
    expect(convert('Not applicable')).toBe('Not applicable');
  });

  it('returns nothing for a section without words', () => {
    for (const html of [
      '',
      '<p></p>',
      '<p> </p>\n<p>&nbsp;</p>',
      '<ul><li></li></ul>',
      '<h2></h2>',
    ]) {
      expect(htmlToMarkdown(html)).toEqual({ imagesOmitted: 0, markdown: '' });
    }
  });

  it('puts a blank line between paragraphs and none of the white space of the source inside one', () => {
    expect(convert('<p>One\n   line&nbsp;of  text. </p>\n\n<p> Another.</p>')).toBe(
      lines('One line of text.', '', 'Another.'),
    );
  });

  it('keeps a line break inside a paragraph', () => {
    expect(convert('<p>first<br/>second<br>third</p>')).toBe(lines('first\\', 'second\\', 'third'));
  });

  it('makes headings, which lose the bold they are already in', () => {
    expect(convert('<h1>A</h1><h2><strong>B</strong> and c</h2><h3>D<br>e</h3><p>f</p>')).toBe(
      lines('# A', '', '## B and c', '', '### D e', '', 'f'),
    );
  });

  it('separates the paragraphs of a div and the text around them', () => {
    expect(convert('before<div><p>a</p>b</div>after')).toBe(
      lines('before', '', 'a', '', 'b', '', 'after'),
    );
  });
});

describe('references', () => {
  it('decodes named, decimal and hexadecimal ones', () => {
    expect(
      convert('<p>&#x2265; 1/3 &#8211; &quot;a&quot; &apos;b&apos; R&amp;D &lt; 2 &gt; 1</p>'),
    ).toBe('≥ 1/3 – "a" \'b\' R&D < 2 > 1');
  });

  it('decodes each of them once', () => {
    // The page shows the five characters `&lt;b`, not `<b`.
    expect(convert('<p>&amp;lt;b and &amp;amp; and &amp;#42;</p>')).toBe(
      '\\&lt;b and \\&amp; and \\&#42;',
    );
  });

  it('leaves one that names no character as written', () => {
    expect(convert('<p>AT&T; a&b c&#0; d&#xD800; e&#x110000;</p>')).toBe(
      'AT\\&T; a&b c\\&#0; d\\&#xD800; e\\&#x110000;',
    );
  });
});

describe('bold and italic', () => {
  it('marks the words and never the space beside them', () => {
    expect(convert('<p><strong>Target: </strong>by <em> 2030 </em>all<b>.</b></p>')).toBe(
      '**Target:** by *2030* all.',
    );
    expect(convert('<p>a <strong><em>both</em></strong> c <i>i</i></p>')).toBe(
      'a ***both*** c *i*',
    );
  });

  it('joins neighbours of one style, and drops empty ones', () => {
    expect(convert('<p><strong>Data</strong><strong> items</strong><strong> </strong>x</p>')).toBe(
      '**Data items** x',
    );
  });

  it('marks part of a word, as one report has it', () => {
    expect(convert('<p>2.c) W<em>age of the lowest paid worker (LPGW </em>is a wage</p>')).toBe(
      '2.c) W*age of the lowest paid worker (LPGW* is a wage',
    );
  });

  it('leaves out marks that would be read as asterisks, between a letter and a bracket', () => {
    expect(convert('<p>n<strong>(max)</strong> and <strong>(min)</strong>n</p>')).toBe(
      'n(max) and (min)n',
    );
  });

  it('marks a line that is nothing but a bold dash', () => {
    expect(convert('<p><strong>-</strong></p>')).toBe('**-**');
  });

  it('leaves out marks between a letter and an address in angle brackets', () => {
    expect(convert('<p>at<em>https://x.org/_a</em></p>')).toBe('at<https://x.org/_a>');
  });
});

describe('text that markdown would read as syntax', () => {
  it.each([
    ['a heading', '# of schools', '\\# of schools'],
    ['a quotation', '&gt; 50 per cent', '\\> 50 per cent'],
    ['a bullet', '- of which women', '\\- of which women'],
    ['a plus', '+ remittances', '\\+ remittances'],
    ['a number with a dot', '1. Poverty', '1\\. Poverty'],
    ['a number with a bracket', '12) Waste', '12\\) Waste'],
    ['a year that ends the line', '2019.', '2019\\.'],
    ['a rule', '---', '\\---'],
    ['an underline', '===', '\\==='],
    ['a task box', '[ ] done', '\\[ ] done'],
    ['a link definition', '[a]: b', '[a]\\: b'],
  ])('escapes %s at the start of a line', (_, text, expected) => {
    expect(convert(`<p>${text}</p>`)).toBe(expected);
    expect(convert(`<p>x<br>${text}</p>`)).toBe(lines('x\\', expected));
    expect(convert(`<ul><li>${text}</li></ul>`)).toBe(`- ${expected}`);
  });

  it('escapes a marker whose characters stand in different tags', () => {
    expect(convert('<p><u>1</u>. Definition</p>')).toBe('1\\. Definition');
    expect(convert('<p><u>#</u> schools</p>')).toBe('\\# schools');
    expect(convert('<p>&amp;<u>amp;</u> <u>[</u>^1]</p>')).toBe('\\&amp; \\[^1]');
  });

  it('leaves the same characters alone where they mean nothing', () => {
    const text = '#hash 1.5 -x 5 * 3 a|b [note] (x) A_B 2019 C:\\dir a ~ b why! {x} $5 +1';
    expect(convert(`<p>${text}</p>`)).toBe(text);
    expect(convert('<p>-5 to 5. 1.5 %</p>')).toBe('-5 to 5. 1.5 %');
  });

  it.each([
    ['asterisks around a word', '*x* y', '\\*x\\* y'],
    ['underscores around a word', '_x_ y', '\\_x_ y'],
    ['a code span', '`x`', '\\`x\\`'],
    ['struck text', '~~x~~', '\\~\\~x\\~~'],
    ['a link', '[a](http://b.c)', '[a\\](http://b.c)'],
    ['an image', '![a](b)', '\\![a\\](b)'],
    ['a footnote mark', 'x[^1]', 'x\\[^1]'],
    ['a tag', '&lt;img src=x&gt;', '\\<img src=x>'],
    ['an address in angle brackets', '&lt;javascript:x&gt;', '\\<javascript:x>'],
    ['a backslash before punctuation', 'a\\*', 'a\\\\\\*'],
    ['a backslash that ends the line', 'dir\\', 'dir\\\\'],
  ])('escapes %s', (_, text, expected) => {
    expect(convert(`<p>${text}</p>`)).toBe(expected);
  });

  it('takes a closing run of number signs in a heading for text', () => {
    expect(convert('<h2>Series C #</h2><h2>C# ##</h2>')).toBe(
      lines('## Series C \\#', '', '## C# \\##'),
    );
  });

  it('shows every character of any text: without the backslashes it is the text itself', async () => {
    const characters = fc.constantFrom(...'ab1 *_~`[]()|\\#+-=!<>&^:;.,"\'é');
    await fc.assert(
      fc.property(fc.array(characters, { maxLength: 40 }), (typed) => {
        const text = typed.join('').replace(/\s+/g, ' ').trim();
        const html = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
        expect(convert(`<p>${html}</p>`).replace(/\\([!-/:-@[-`{-~])/g, '$1')).toBe(text);
        expect(htmlToPlainLines(`<p>${html}</p>`)).toEqual(text === '' ? [] : [text]);
      }),
      { numRuns: 500, seed: 20261223 },
    );
  });
});

describe('links', () => {
  it('keeps the target of a web link', () => {
    expect(convert('<p>See <a href="https://unstats.un.org/sdgs/">the site</a>.</p>')).toBe(
      'See [the site](<https://unstats.un.org/sdgs/>).',
    );
    expect(convert('<p><a href="HTTP://a.b/?x=1&amp;y=2">q</a></p>')).toBe(
      '[q](<HTTP://a.b/?x=1&y=2>)',
    );
  });

  it('writes a link whose text is its address once', () => {
    expect(convert('<p><a href="https://a.b/x_y">https://a.b/x_y</a></p>')).toBe(
      '<https://a.b/x_y>',
    );
  });

  it.each([
    ['a script', 'javascript:alert(1)'],
    ['a script in other letters', 'JaVaScRiPt:alert(1)'],
    ['a script behind a space', ' &#10; javascript:alert(1)'],
    ['a script broken by a line break', 'java&#10;script:alert(1)'],
    ['a script written with references', '&#106;avascript&#58;alert(1)'],
    ['a web address after another scheme', 'javascript:https://a.b'],
    ['data', 'data:text/html,x'],
    ['a file', 'file:///C:\\docs\\a.pdf'],
    ['an email address', 'mailto:a@b.c'],
    ['a relative target', '/sdgs/metadata'],
    ['a target without a scheme', '//a.b/c'],
    ['nothing', ''],
  ])('keeps only the text of a link to %s', (_, href) => {
    expect(convert(`<p>the <a href="${href}">guide</a>, p. 5</p>`)).toBe('the guide, p. 5');
  });

  it('keeps only the text of a link without a target', () => {
    expect(convert('<p><a name="top">Top</a> <a>x</a></p>')).toBe('Top x');
  });

  it('does not let the text or the target end the link early', () => {
    expect(convert('<p><a href="https://a.b/(c)&gt;d e">[t] u](http://evil.org)</a></p>')).toBe(
      '[\\[t\\] u\\](http://evil.org)](<https://a.b/(c)\\>d e>)',
    );
  });

  it('does not let the character before a link make an image of it', () => {
    expect(convert('<p>Wow!<a href="https://a.b">go</a></p>')).toBe('Wow\\![go](<https://a.b>)');
  });

  it('leaves out the white space that a target may hold, as a browser does', () => {
    expect(convert('<p><a href="\n https://a.b/\nc ">x</a></p>')).toBe('[x](<https://a.b/c>)');
  });

  it('puts the paragraphs of a link or a heading on one line, a space between them', () => {
    expect(convert('<a href="https://a.b"><p>a</p><p>b</p></a>')).toBe('[a b](<https://a.b>)');
    expect(convert('<h2><p>a</p><p>b</p></h2>')).toBe('## a b');
  });

  it('keeps the space at the edges of a link outside it', () => {
    expect(convert('<p>see<a href="https://a.b"> this </a>now</p>')).toBe(
      'see [this](<https://a.b>) now',
    );
  });

  it('puts an address in running text in angle brackets when an escape would break it', () => {
    expect(
      convert('<p>See http://www.x.org/_layouts/15/a_b.aspx. And http://x.org/a_b_c, ok</p>'),
    ).toBe('See <http://www.x.org/_layouts/15/a_b.aspx>. And http://x.org/a_b_c, ok');
  });
});

describe('superscripts and subscripts', () => {
  it.each([
    ['10<sup>5</sup>', '10⁵'],
    ['10<sup>-2</sup> m<sup>3</sup>', '10⁻² m³'],
    ['CO<sub>2</sub> and PM<sub>2</sub>', 'CO₂ and PM₂'],
    ['90<sup>th</sup> of the 1<sup>st</sup>', '90ᵗʰ of the 1ˢᵗ'],
  ])('writes %s in the characters made for it', (html, expected) => {
    expect(convert(`<p>${html}</p>`)).toBe(expected);
  });

  it.each([
    // No comma, no `d` and no `w` exist below the line, no `q` above it.
    ['x<sub>i,j</sub>', 'x_(i,j)'],
    ['SDG241<sub>a+d </sub>is', 'SDG241_(a+d) is'],
    ['x<sub>w</sub>', 'x_(w)'],
    ['x<sup>q</sup>', 'x^(q)'],
    ['5<sup>*</sup>', '5^(\\*)'],
  ])('writes %s in brackets, whole, when one character has no such form', (html, expected) => {
    expect(convert(`<p>${html}</p>`)).toBe(expected);
  });

  it('escapes the underscore only where it could open emphasis', () => {
    // After a letter it cannot, after the sum sign it can.
    expect(convert('<p>&#x2211;<sub>q</sub> x<sub>q</sub></p>')).toBe('∑\\_(q) x_(q)');
  });

  it('drops an empty one and keeps its space', () => {
    expect(convert('<p>a<sup> </sup>b<sub></sub>c</p>')).toBe('a bc');
  });
});

describe('footnotes', () => {
  it('writes the mark and the note of a published section', () => {
    expect(convertFixture('footnote.html.txt')).toBe(
      lines(
        'Once the series have been computed at the national level, they are aggregated at the regional level. Regional counts for persons held are calculated for each year by multiplying the average regional rate per 100,000 population with the total population of the respective region (divided by 100,000).[^2] The regions are the ones from the United Nations “[Standard Country or Area Codes for Statistical Use](<https://unstats.un.org/unsd/methodology/m49/>)”. Each country or area is included in one region only.',
        '',
        '[^2]: For countries without any data points since the year 2000, this means that the regional rate is applied. ↑',
      ),
    );
  });

  const MARK = '<sup><a href="#footnote-2" id="footnote-ref-2">[1]</a></sup>';

  it('does not let what follows a mark change it', () => {
    expect(convert(`<p>rate${MARK}(men)</p>`)).toBe('rate[^1]\\(men)');
    expect(convert(`<p>${MARK}: note</p>`)).toBe('[^1]\\: note');
  });

  it('indents the second paragraph of a note, so that it stays with it', () => {
    const note =
      '<div><sup class="footnote-number" id="footnote-2">1</sup><p>One.</p><p>Two.</p></div>';
    expect(convert(`<p>x${MARK}</p><div class="footnotes">${note}</div>`)).toBe(
      lines('x[^1]', '', '[^1]: One.', '', '    Two.'),
    );
  });

  it('takes a link to another place on the page for text', () => {
    expect(convert('<p>see <a href="#annex">Annex 2</a></p>')).toBe('see Annex 2');
  });
});

describe('lists', () => {
  it('nests the lists of a published section', () => {
    expect(convertFixture('list-nested.html.txt')).toBe(
      lines(
        'Reference period: last calendar year',
        '',
        '- 1. Quantities and farm gate prices (or value of production) of the 5 main crops and/or livestock products and by-products produced by the farm',
        '  2. Quantities and farm gate prices (or value of production) of other agricultural products (agro-forestry or aquaculture products etc.) produced by the farm',
        '  3. Agricultural land area of the holding',
      ),
    );
  });

  it('nests three levels, and keeps the paragraphs of one item together', () => {
    const html =
      '<ul><li>a<ul><li>b<ol><li>c</li><li>d</li></ol></li></ul></li><li><p>e</p><p>f</p></li></ul>';
    expect(convert(html)).toBe(lines('- a', '  - b', '    1. c', '    2. d', '- e', '', '  f'));
  });

  it('numbers past nine and indents what belongs to an item by the width of its marker', () => {
    const items = Array.from({ length: 10 }, (_, i) => `<li>item ${i + 1}</li>`);
    const [ninth, tenth] = convert(
      `<ol>${items.join('')}</ol>`.replace('10<', '10<p>more</p><'),
    ).split('\n10. ');
    expect(ninth?.split('\n').at(-1)).toBe('9. item 9');
    expect(tenth).toBe(lines('item 10', '', '    more'));
  });
});

describe('tables', () => {
  it('repeats the value of a cell in every row and column it spans', () => {
    const direct = 'Direct measurement (for food-only waste streams)';
    const composition =
      'Waste composition analysis (for waste streams in which food is mixed with non-food)';
    const everywhere = `${direct} | ${composition} | Volumetric assessment`;
    const diaries = 'Diaries (for material going down sewer, home composted or fed to animals';
    const measured = Array(6).fill('**Methods of measurement**').join(' | ');
    expect(convertFixture('table-spans.html.txt')).toBe(
      lines(
        `| **Stages of the food supply chain** | ${measured} |`,
        '| --- | --- | --- | --- | --- | --- | --- |',
        `| Manufacturing / processing (if included) | ${everywhere} | Mass Balance |  |  |`,
        `| Retail and other distribution of food | ${everywhere} | Mass Balance | Counting/ scanning |  |`,
        `| Food service (out-of-home consumption in restaurants, schools, hospitals, other canteens, etc.) | ${everywhere} |  | Counting/ scanning | ${diaries} |`,
        `| Households | ${everywhere} |  |  | ${diaries} |`,
      ),
    );
  });

  it('spans rows and columns with one cell', () => {
    const html =
      '<table><tr><td rowspan="2" colspan="2">a</td><td>b</td></tr><tr><td>c</td></tr><tr><td>d</td><td>e</td><td>f</td></tr></table>';
    expect(convert(html)).toBe(
      lines('| a | a | b |', '| --- | --- | --- |', '| a | a | c |', '| d | e | f |'),
    );
  });

  it('gives a cell no more columns than HTML does', () => {
    const [header] = convert('<table><tr><td colspan="999999">a</td></tr></table>').split('\n');
    expect(header?.match(/a/g)).toHaveLength(1_000);
  });

  it('fills up short rows and leaves out empty ones', () => {
    const html =
      '<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td></td><td> </td></tr><tr><td>c</td></tr></tbody></table>';
    expect(convert(html)).toBe(lines('| a | b |', '| --- | --- |', '| c |  |'));
  });

  it('reads a span that is no number as one', () => {
    expect(convert('<table><tr><td colspan="x">a</td><td rowspan="0">b</td></tr></table>')).toBe(
      lines('| a | b |', '| --- | --- |'),
    );
  });

  it('escapes the border of a cell and what stands before one', () => {
    expect(convert('<table><tr><td>a|b</td><td>c\\|d</td><td>e\\</td></tr></table>')).toBe(
      lines('| a\\|b | c\\\\\\|d | e\\\\ |', '| --- | --- | --- |'),
    );
  });

  it('leaves alone what is syntax only at the start of a line', () => {
    expect(convert('<table><tr><td>1. x</td><td># y</td><td>&gt; 5</td></tr></table>')).toBe(
      lines('| 1. x | # y | > 5 |', '| --- | --- | --- |'),
    );
  });

  it('escapes the border inside links and addresses', () => {
    const html =
      '<table><tr><td><a href="https://x.y/a|b">l|k</a></td><td>http://z.w/_a|b</td></tr></table>';
    expect(convert(html)).toBe(
      lines('| [l\\|k](<https://x.y/a\\|b>) | <http://z.w/_a\\|b> |', '| --- | --- |'),
    );
  });

  it('keeps paragraphs, breaks and lists of a cell on its one line', () => {
    const html =
      '<table><tr><td><p>a</p><p>b<br>c</p></td><td>d<ol><li>e</li><li>f<ul><li>g</li></ul></li></ol></td></tr></table>';
    const [row] = convert(html).split('\n');
    expect(row).toMatch(/^\| a<br>b<br>c \| d<br>1\. e<br>2\. f<br> *- g \|$/);
  });

  it('repeats a spanning cell only as often as a table can need', () => {
    const cell = `<td colspan="1000" rowspan="200">${'x'.repeat(200)}</td>`;
    const html = `<table><tr>${cell}</tr>${'<tr><td>y</td></tr>'.repeat(100)}</table>`;
    const markdown = convert(html);
    expect(markdown.length).toBeLessThan(2_000_000);
    expect(markdown.match(/y/g)).toHaveLength(100);
    expect(markdown).toContain('x'.repeat(200));
  });

  it('keeps the asterisks that mark a note and its explanation in one cell', () => {
    // The lines of a cell are one line of markdown, where `*<br>*` is emphasis and shows no asterisk.
    expect(convert('<table><tr><td><p>Total *</p><p>* estimated</p></td></tr></table>')).toBe(
      lines('| Total \\*<br>\\* estimated |', '| --- |'),
    );
  });

  it('keeps every word of a table inside a cell, and of a caption', () => {
    const html =
      '<table><caption>Table 1</caption><tr><td>o</td><td><table><tr><td>p</td><td>q</td></tr><tr><td>r</td><td>s</td></tr></table></td></tr></table>';
    expect(convert(html)).toBe(lines('Table 1', '', '| o | p \\| q<br>r \\| s |', '| --- | --- |'));
  });

  it('separates a table from the text around it', () => {
    expect(convert('<p>a</p><table><tr><td>b</td></tr></table>c')).toBe(
      lines('a', '', '| b |', '| --- |', '', 'c'),
    );
  });
});

describe('formulas', () => {
  it('reads the characters that the source escapes twice', () => {
    expect(convertFixture('formula-less-than.html.txt')).toBe('CR<-0.10');
  });

  it('writes a fraction in the brackets the source gives', () => {
    expect(convertFixture('formula-brackets.html.txt')).toBe(
      '= 100[(Number of people living in IHH)/(Urban/City population)]',
    );
  });

  it('writes limits below and above a sum', () => {
    // Global food loss index. The underscore after a sum sign could open emphasis, after a letter not.
    expect(convertFixture('formula-sums.html.txt')).toBe(
      'GFLI_(t)= (∑\\_(i=1)^(G)FLI_(it)×w_(i))/(∑\\_(i=1)^(G)w_(i))×100',
    );
  });

  it('gives each row of a formula its own line', () => {
    expect(convertFixture('formula-rows.html.txt')).toBe(
      lines(
        'Liquid assets to\\',
        'short term liabilities=(Liquid assets)/(Short term liabilities)∙100%',
      ),
    );
  });

  it.each([
    ['msub', '<msub><mi>x</mi><mi>t</mi></msub>', 'x_(t)'],
    ['msup', '<msup><mi>x</mi><mn>2</mn></msup>', 'x^(2)'],
    ['munder', '<munder><mo>&#x2211;</mo><mi>j</mi></munder>', '∑\\_(j)'],
    ['msubsup', '<msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup>', 'x_(i)^(2)'],
    ['munderover', '<munderover><mo>&#x2211;</mo><mi>i</mi><mi>n</mi></munderover>', '∑\\_(i)^(n)'],
    ['mfenced', '<mfenced separators="|"><mi>x</mi></mfenced>', '(x)'],
    ['a brace before cases', '<mfenced open="{" separators="|"><mi>x</mi></mfenced>', '{x'],
    ['an invisible operator', '<mi>f</mi><mo>&#x2061;</mo><mi>x</mi>', 'fx'],
    ['mfrac', '<mfrac><mi>a</mi><mrow><mi>b</mi><mi>c</mi></mrow></mfrac>', '(a)/(bc)'],
  ])('writes %s as text', (_, html, expected) => {
    expect(convert(`<math>${html}</math>`)).toBe(expected);
  });

  it('nests formulas and keeps an element it does not know', () => {
    const html =
      '<p>so <math><mfrac><msub><mi>x</mi><mi>t</mi></msub><mfenced><mfrac><mn>1</mn><mn>2</mn></mfrac></mfenced></mfrac><mspace/><mtext>max</mtext></math> holds</p>';
    expect(convert(html)).toBe('so (x_(t))/(((1)/(2)))max holds');
  });

  it('escapes a formula like any other text of a cell', () => {
    expect(
      convert('<table><tr><td><math><mo>|</mo><mi>x</mi><mo>|</mo></math></td></tr></table>'),
    ).toBe(lines('| \\|x\\| |', '| --- |'));
  });
});

describe('images', () => {
  it('replaces and counts each one, however large, and shows nothing of its data', () => {
    const image = `<img src="data:image/png;base64,${'iVBORw0KGgo'.repeat(40_000)}" alt="x">`;
    expect(
      htmlToMarkdown(`<p>Formula: ${image}</p><table><tr><td>${image}</td></tr></table>`),
    ).toEqual({
      imagesOmitted: 2,
      markdown: lines(`Formula: ${IMAGE_NOTE}`, '', `| ${IMAGE_NOTE} |`, '| --- |'),
    });
  });

  it('does not let what follows the note make a link of it', () => {
    expect(convert('<p><img src="x">(Figure 1)</p>')).toBe(`${IMAGE_NOTE}\\(Figure 1)`);
  });
});

describe('damaged and unknown markup', () => {
  it('drops an unknown tag and keeps its text', () => {
    expect(convert('<p>a <custom-tag x="1">b</custom-tag> <o:p>c</o:p> <font>d</font></p>')).toBe(
      'a b c d',
    );
  });

  it('reads tags in capitals', () => {
    expect(convert('<P>a <STRONG>b</STRONG></P><UL><LI>c</LI></UL>')).toBe(
      lines('a **b**', '', '- c'),
    );
  });

  it('ends an unclosed tag where the element around it ends', () => {
    expect(convert('<p>a <strong>b</p><p>c</p>')).toBe(lines('a **b**', '', 'c'));
    expect(convert('<div><ul><li>a</div><p>b</p>')).toBe(lines('- a', '', 'b'));
  });

  it('ignores an end tag that closes nothing', () => {
    expect(convert('</div><p>a</strong> b</p></p></table>')).toBe('a b');
  });

  it('keeps text beside a "<" that opens no tag', () => {
    expect(convert('<p>a < b, c<3, d <= e</p>')).toBe('a < b, c<3, d <= e');
  });

  it('keeps everything after a tag that is cut off', () => {
    expect(convert('<p>one</p><p>two <a href="https://a.b/c')).toBe(
      lines('one', '', 'two \\<a href="https://a.b/c'),
    );
  });

  it('reads on after a quote that never closes', () => {
    expect(convert('<p title="x>one</p><p>two</p>')).toBe(lines('one', '', 'two'));
  });

  it('is not misled by a ">" inside an attribute', () => {
    expect(convert('<p title="a > b">one</p>')).toBe('one');
  });

  it.each([
    'b',
    'div',
    'ul><li',
    'table><tr><td',
    'sup',
    'a href="https://x.y"',
    'h2',
    'math><mrow',
  ])('keeps the text below 5,000 levels of <%s>', (tag) => {
    const html = `${`<${tag}>`.repeat(5_000)}2030`;
    // Raised digits are digits of their own until they are normalised.
    expect(convert(html).normalize('NFKC')).toContain('2030');
  });
});

describe('the work it takes', () => {
  /** Built so that a second look at what was read before would show. */
  const HOSTILE: readonly (readonly [string, (count: number) => string])[] = [
    ['"<" alone', (count) => '<'.repeat(count)],
    ['tags that never end', (count) => '<a '.repeat(count)],
    ['quotes that never close', (count) => '<a "'.repeat(count)],
    ['an apostrophe in a quotation', (count) => `<a "'>`.repeat(count)],
    ['end tags that close nothing', (count) => `${'<b>'.repeat(200)}${'</i>'.repeat(count)}`],
    ['start tags, then their end tags', (count) => '<b>'.repeat(count) + '</b>'.repeat(count)],
    ['attributes without an end', (count) => `<a ${'x="'.repeat(count)}>y</a>`],
    ['"&" without an end', (count) => `&${'a'.repeat(count)}`],
    ['many "&"', (count) => '&'.repeat(count)],
    ['dashes', (count) => `<p>${'-'.repeat(count)}a</p>`],
    ['number signs that do not end a heading', (count) => `<h2>${'# '.repeat(count)}a</h2>`],
    ['digits', (count) => `${'1'.repeat(count)}.`],
    ['brackets', (count) => '['.repeat(count)],
    ['white space', (count) => `a${' '.repeat(count)}b`],
    ['addresses run together', (count) => 'http://'.repeat(count)],
    ['an address of dots', (count) => `http://${'.'.repeat(count)}`],
    ['styles in turn', (count) => '<em>a</em><strong>b</strong> '.repeat(count)],
    ['links inside links', (count) => '<a href="https://a.b">x'.repeat(count)],
    [
      'rows',
      (count) => `<table>${'<tr><td rowspan=3>a</td><td>b</td></tr>'.repeat(count)}</table>`,
    ],
  ];

  it.each(HOSTILE)('stays in proportion to the length of the input: %s', (_, make) => {
    const perCharacter = [1_000, 4_000].map((count) => {
      const html = make(count);
      const read = countWork(() => {
        htmlToMarkdown(html);
        htmlToPlainLines(html);
      });
      return read / html.length;
    });
    // Each character is read by a handful of expressions, one after another.
    expect(Math.max(...perCharacter)).toBeLessThan(25);
  });
});

describe('htmlToPlainLines', () => {
  it('gives one entry per paragraph or line, unescaped and without footnotes', () => {
    const html =
      '<p>AG_X - Volume (m<sup>3</sup>) [1.1.1]<sup><a href="#footnote-1">[1]</a></sup></p>\n<p>a_b<br/>R&amp;D <a href="https://q.r">*<strong>z</strong>*</a></p><div class="footnotes"><div><sup class="footnote-number">1</sup><p>A note.</p></div></div>';
    expect(htmlToPlainLines(html)).toEqual(['AG_X - Volume (m³) [1.1.1]', 'a_b', 'R&D *z*']);
  });

  it('reads text without any tag, and none at all', () => {
    expect(htmlToPlainLines('2024-07-29')).toEqual(['2024-07-29']);
    expect(htmlToPlainLines('')).toEqual([]);
    expect(htmlToPlainLines('<p> &nbsp; </p>')).toEqual([]);
  });

  it('keeps the text of a link that stands inside a superscript or an unclosed link', () => {
    expect(htmlToPlainLines('<p>WHO<sup><a href="https://a.b">2</a></sup></p>')).toEqual(['WHO²']);
    expect(
      htmlToPlainLines('<p>ILO <a href="https://a.b">and <a href="https://c.d">WHO</a></p>'),
    ).toEqual(['ILO and WHO']);
  });

  it('gives list items and cells their own entries', () => {
    expect(
      htmlToPlainLines(
        '<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul><table><tr><td>d</td><td>e</td></tr></table>',
      ),
    ).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
