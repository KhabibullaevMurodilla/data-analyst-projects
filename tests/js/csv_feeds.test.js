import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV, profile, num, toTime} from '../../site/js/lib/csv.js';
import {parseRows} from '../../site/js/feeds/worldbank.js';

test('parseCSV handles quotes, commas, CRLF, BOM', () => {
  const p = parseCSV('﻿name,note\r\n"Smith, J","said ""hi"""\r\nLee,ok\r\n');
  assert.deepEqual(p.headers, ['name', 'note']); assert.deepEqual(p.rows, [['Smith, J', 'said "hi"'], ['Lee', 'ok']]);
});
test('parseCSV detects semicolons and tabs', () => { assert.equal(parseCSV('a;b\n1;2\n').rows[0][1], '2'); assert.equal(parseCSV('a\tb\n1\t2\n').rows[0][1], '2'); });
test('parseCSV rejects files with no data', () => assert.throws(() => parseCSV('a,b\n')));
test('parseCSV keeps a final line without newline and blank headers get names', () => { const p = parseCSV(',b\n1,2'); assert.equal(p.headers[0], 'column_1'); assert.equal(p.rows.length, 1); });
test('profile infers types', () => {
  const p = parseCSV('n,d,c,t\n1,2020-01-01,a,hello world 1\n2,2020-02-01,b,another one\n3,2020-03-01,a,third text\n4,2020-04-01,b,fourth\n5,2020-05-01,a,fifth\n'), t = Object.fromEntries(profile(p).map(c => [c.name, c.type]));
  assert.deepEqual(t, {n: 'number', d: 'date', c: 'category', t: 'text'});
});
test('num handles thousands separators and blanks', () => { assert.equal(num('1,234.5'), 1234.5); assert.equal(num(''), null); assert.equal(num('abc'), null); });
test('toTime handles ISO, tweet-style and UK dates', () => { assert.ok(toTime('2017-08-01 16:23:56') > 0); assert.ok(toTime('2017-08-01 16:23:56 +0000') > 0); assert.equal(toTime('31/12/2020'), Date.UTC(2020, 11, 31)); assert.equal(toTime('nonsense'), null); });

test('World Bank parser reads the documented shape', () => {
  const rows = parseRows([{page: 1, total: 2}, [{indicator: {id: 'X'}, country: {id: 'UZ', value: 'Uzbekistan'}, countryiso3code: 'UZB', date: '2022', value: 72.1}, {country: {id: 'UZ', value: 'Uzbekistan'}, countryiso3code: 'UZB', date: '2021', value: null}]]);
  assert.deepEqual(rows, [{code: 'UZB', name: 'Uzbekistan', year: 2022, value: 72.1}, {code: 'UZB', name: 'Uzbekistan', year: 2021, value: null}]);
});
test('World Bank parser surfaces API error messages and empty results', () => {
  assert.throws(() => parseRows([{message: [{id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid'}]}]), /not valid/);
  assert.deepEqual(parseRows([{page: 1}, null]), []); assert.throws(() => parseRows({oops: 1}));
});
