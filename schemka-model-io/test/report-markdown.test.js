import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMarkdown } from '../src/report-markdown.js';
test('closed Markdown renders unordered/ordered lists separated from paragraphs and retains inert markup', () => {
 const result=reportMarkdown('Before\n- one\n- **two**\n\n1. first\n2. <img src=x>\n\nAfter\n```\n- literal\n```');
 assert.match(result, /<p>Before<\/p>\n<ul><li>one<\/li><li><strong>two<\/strong><\/li><\/ul>/);
 assert.match(result, /<ol><li>first<\/li><li>&lt;img src=x&gt;<\/li><\/ol>/); assert.match(result, /<pre><code>- literal<\/code><\/pre>/); assert.doesNotMatch(result, /<img/);
});


test('file-link preview marking is opt-in and follows only the parsed Markdown target', () => {
 const file = 'See [Local file](file:///example.txt)';
 const unchanged = '<p>See Local file (file:///example.txt)</p>';
 const code = 'See `[Not a link](file:///inline.txt)`';
 const fenced = '```md\n[Not a link](file:///fenced.txt)\n```';
 const profile = 'See [Profile](profile://example.test)';
 const query = 'See [Remote](https://example.test/?next=file://example.txt)';
 const fileVariants = [reportMarkdown(file), reportMarkdown(file, { externalLinks: false }), reportMarkdown(file, { externalLinks: true })];
 const marked = [file, profile, code, fenced, query].map(markdown =>
   reportMarkdown(markdown, { externalLinks: true, markFileLinks: true }).includes('class="file-link-refused"'));
 assert.deepEqual({
   fileVariants,
   marked,
   queryHtml: reportMarkdown(query, { externalLinks: true, markFileLinks: true }),
 }, {
   fileVariants: [unchanged, unchanged, unchanged],
   marked: [true, false, false, false, false],
   queryHtml: '<p>See <a href="https://example.test/?next=file://example.txt" target="_blank" rel="noopener noreferrer">Remote</a></p>',
 });
});
