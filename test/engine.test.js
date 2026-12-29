/* node test/engine.test.js */
const fs = require('fs'); const path = require('path'); const assert = require('assert');
global.window = global;
['data', 'engine', 'export'].forEach((f) => (0, eval)(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8')));
const base = { rows: ['stream'], cols: [{ f: 'year', dir: 'asc' }], values: [{ f: 'redd', agg: 'count' }], filters: [{ f: 'common', in: ['Coho Salmon'] }, { f: 'year', op: 'between', a: 2015, b: 2024 }], joins: {} };
const view = { sort: { key: 'label', dir: 'asc' }, filters: {} };
const go = (o, v = {}, s = '') => { const r = Engine.run({ ...base, ...o }); return { r, ...Engine.rows(r, { ...view, ...v }, s, new Set()) }; };
const vals = (x) => x.cols.map((c) => x.total.vals[c.key]);

let x = go({});
assert.deepStrictEqual(vals(x), [244, 382, 179, 246, 399, 332, 212, 355, 313, 517, 3179]);
assert.strictEqual(x.rows.length, 19);
assert.strictEqual(x.rows[1].vals['2022|0'], null, 'Big River was not surveyed in 2022');
assert.strictEqual(x.rows[2].vals['2017|0'], 0, 'Big Salmon Creek was surveyed and had none');
assert.strictEqual(Engine.emptyReason(x.r, x.cols[7], null), 'Not surveyed in 2022');

x = go({}, { sort: { key: '2024|0', dir: 'desc' }, filters: { '2024|0': { op: 'min', a: 20 } } });
assert.strictEqual(x.shown.length, 10); assert.strictEqual(vals(x)[10], 2724); assert.strictEqual(x.total.label, 'Total Shown');
assert.strictEqual(x.rows[0].label, 'Lagunitas Creek');

const three = [{ f: 'redd', agg: 'count' }, { f: 'visit', agg: 'count' }, { f: 'temp', agg: 'avg' }];
x = go({ rows: ['watershed', 'stream'], cols: [], values: three });
assert.deepStrictEqual(vals(x).slice(0, 2), [3179, 1455]); assert.strictEqual(vals(x)[2].toFixed(1), '10.4');
assert.deepStrictEqual(x.rows.filter((r) => r.group).map((r) => [r.label, r.vals[x.cols[0].key], r.vals[x.cols[1].key], r.vals[x.cols[2].key].toFixed(1)]),
  [['Big-Navarro-Garcia', 2229, 1058, '10.2'], ['Gualala-Salmon', 20, 74, '11.2'], ['Russian', 265, 82, '11.7'], ['Tomales-Drake Bays', 665, 241, '10.7']]);

x = go({ rows: ['watershed', 'stream'], values: three.slice(0, 2), filters: [base.filters[0], { f: 'year', op: 'between', a: 2020, b: 2024 }] });
assert.deepStrictEqual(vals(x).slice(-2), [1729, 721]);

/* Splitting by a field never changes the total. */
for (const f of ['obs', 'age', 'method', 'loc', 'common', 'plen', 'date']) assert.strictEqual(vals(go({ rows: [f] })).pop(), 3179, f);
assert.strictEqual(vals(go({ rows: ['watershed', 'stream', 'loc'] })).pop(), 3179);
/* Keeping only visits with redds drops visits, never redds. */
x = go({ values: three.slice(0, 2), joins: { 'redd-header': 'only' } });
assert.strictEqual(vals(x).slice(-2)[0], 3179); assert.ok(vals(x).slice(-2)[1] < 1455);
/* A second table does not multiply the first. */
assert.strictEqual(vals(go({ cols: [], values: [{ f: 'redd', agg: 'count' }, { f: 'fish', agg: 'sum' }] }))[0], 3179);
/* Dropping redds with no species matters only without a species filter. */
const none = go({ filters: [] }); const only = go({ filters: [], joins: { 'redd-species': 'only' } });
assert.ok(vals(only).pop() < vals(none).pop());
const t = Date.now(); go({ rows: ['stream', 'loc', 'date'], filters: [] }); go({ cols: [{ f: 'date', dir: 'asc' }], filters: [] });
console.log('all passed;', CMP.visits.length, 'visits,', CMP.visits.reduce((s, v) => s + v.redd.length, 0), 'redds; two large queries', Date.now() - t, 'ms');
Exporter.make('xlsx', [['Stream', '2024 (°C)'], ['A & B <x>', 1.5], ['Not surveyed', null]]).arrayBuffer().then((b) => fs.writeFileSync(process.argv[2] || '/dev/null', Buffer.from(b)));
