// Every English text has its French version, and none is left over
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const docs = path.join(__dirname, '../docs/'),
  read = (f) => fs.readFileSync(docs + f, 'utf8');
require(docs + 'fr.js');

const used = new Set();
for (const f of ['demo.js', 'app/app.js'])
  for (const [, call, args] of read(f).matchAll(/\b(locn?)\(([\s\S]{0,700}?)\)/g)) {
    const texts = [...args.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) =>
      (m[1] ?? m[2]).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'),
    );
    texts.slice(0, call === 'locn' ? 2 : 1).forEach((t) => used.add(t));
  }
for (const f of ['index.html', 'app/index.html']) {
  const html = read(f).replace(/\s+/g, ' ').replace(/ >/g, '>');
  for (const m of html.matchAll(/<(\w+)[^>]* data-t>/g)) {
    const from = m.index + m[0].length;
    used.add(html.slice(from, html.indexOf(`</${m[1]}>`, from)).trim());
  }
  for (const [tag, names] of html.matchAll(/<[^>]* data-ta="([^"]+)"[^>]*>/g))
    for (const n of names.split(',')) used.add(tag.match(new RegExp(` ${n}="([^"]*)"`))[1]);
}
test('texts are translated', () => {
  assert.ok(used.size > 300, `only ${used.size} texts found`);
  assert.deepEqual(
    [...used].filter((t) => !(t in FR)),
    [],
  );
});
test('values survive the translation', () => {
  const values = (s) => [...new Set(s.match(/\{\d\}/g))].sort().join();
  for (const [en, fr] of Object.entries(FR)) assert.equal(values(fr), values(en), en);
});
test('no translation is left over', () => {
  // Names that reach loc() through a variable
  const byName = [...Object.keys(FR)].filter((t) => !used.has(t));
  const code = read('app/core.js') + read('app/app.js');
  assert.deepEqual(
    byName.filter((t) => !code.includes(t)),
    [],
  );
});
