/* Turns a query (rows, columns, values, filters, table connections) into a table.
   AG Grid Community has no row grouping, pivoting or totals, so they are worked out here. */
(function () {
  'use strict';
  const { FIELDS, TABLES, field, visits } = window.CMP;
  const FACTS = Object.keys(TABLES).filter((t) => TABLES[t].fact);
  const TOTAL = '\u0000total';
  const UNKNOWN = '\u0000unknown';

  const AGGS = {
    count: { menu: 'Count', label: (f) => 'Count of ' + f.plural, short: (f) => f.short || f.plural },
    sum: { menu: 'Total', label: (f) => 'Total ' + f.label, short: (f) => f.label },
    avg: { menu: 'Average', label: (f) => 'Average ' + f.label, unit: true },
    min: { menu: 'Smallest', label: (f) => 'Smallest ' + f.label, unit: true },
    max: { menu: 'Largest', label: (f) => 'Largest ' + f.label, unit: true },
  };
  const aggsFor = (f) => (f.type === 'num' ? (f.sum ? ['sum', 'avg', 'min', 'max'] : ['avg', 'min', 'max']) : ['count']);
  const valueLabel = (v) => AGGS[v.agg].label(field[v.f]);
  const valueHeader = (v) => valueLabel(v) + (AGGS[v.agg].unit && field[v.f].unit ? ` (${field[v.f].unit})` : '');
  const valueShort = (v) => (AGGS[v.agg].short ? AGGS[v.agg].short(field[v.f]) : valueHeader(v));

  const fmtDate = (s) => `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`;
  function display(fid, raw) {
    if (raw === UNKNOWN || raw == null) return 'Unknown';
    const f = field[fid];
    if (f.codes) return f.codes[raw] || String(raw);
    if (f.type === 'date') return fmtDate(raw);
    return String(raw);
  }
  const compareRaw = (fid, a, b) => {
    if (a === b) return 0;
    if (a === UNKNOWN) return 1;
    if (b === UNKNOWN) return -1;
    const t = field[fid].type;
    if (t === 'num' || t === 'year') return a - b;
    if (field[fid].codes) return String(a) < String(b) ? -1 : 1;
    return String(a).localeCompare(String(b));
  };

  /* Distinct stored values of a field, in order. */
  const distinctCache = {};
  function distinct(fid) {
    if (distinctCache[fid]) return distinctCache[fid];
    const f = field[fid];
    const s = new Set();
    visits.forEach((v) => {
      if (f.table === 'header' || f.table === 'location') s.add(v[fid]);
      else if (f.table === 'species') FACTS.forEach((t) => v[t].forEach((r) => s.add(r.species ? r.species[fid] : UNKNOWN)));
      else v[f.table].forEach((r) => s.add(r[fid]));
    });
    return (distinctCache[fid] = [...s].sort((a, b) => compareRaw(fid, a, b)));
  }

  function test(filter, raw) {
    if (filter.in) return filter.in.includes(raw);
    if (raw == null || raw === UNKNOWN) return false;
    if (filter.op === 'between') return raw >= filter.a && raw <= filter.b;
    if (filter.op === 'min') return raw >= filter.a;
    if (filter.op === 'max') return raw <= filter.a;
    return raw === filter.a;
  }

  const isFact = (fid) => TABLES[field[fid].table].fact;
  const isSpecies = (fid) => field[fid].table === 'species';

  function usedFields(q) {
    return [...q.rows, ...q.cols.map((c) => c.f), ...q.values.map((v) => v.f), ...q.filters.map((x) => x.f)];
  }
  function usedFacts(q) {
    const used = usedFields(q);
    const facts = FACTS.filter((t) => used.some((f) => field[f].table === t));
    if (!facts.length && used.some(isSpecies)) facts.push('redd');
    return facts;
  }
  /* The tables a query touches, as pairs. */
  function connections(q) {
    const used = usedFields(q);
    const facts = usedFacts(q);
    const out = facts.map((t) => ({ id: t + '-header', from: t, to: 'header', key: 'HeaderID' }));
    if (used.some((f) => field[f].table === 'location')) out.push({ id: 'header-location', from: 'header', to: 'location', key: 'LocationID' });
    if (used.some(isSpecies)) facts.forEach((t) => out.push({ id: t + '-species', from: t, to: 'species', key: 'TaxonID' }));
    return out;
  }

  /* Every join the database defines between a set of tables. */
  function joins(tables) {
    const has = (t) => tables.includes(t);
    const facts = FACTS.filter(has);
    return [
      ...(has('header') ? facts.map((t) => ({ id: t + '-header', from: t, to: 'header', key: 'HeaderID' })) : []),
      ...(has('header') && has('location') ? [{ id: 'header-location', from: 'header', to: 'location', key: 'LocationID' }] : []),
      ...(has('species') ? facts.map((t) => ({ id: t + '-species', from: t, to: 'species', key: 'TaxonID' })) : []),
    ];
  }

  function run(q) {
    const facts = usedFacts(q);
    const dims = [...q.rows, ...q.cols.map((c) => c.f)];
    const visitFilters = q.filters.filter((x) => !isFact(x.f) && !isSpecies(x.f));
    const speciesFilters = q.filters.filter((x) => isSpecies(x.f));
    const factFilters = {};
    FACTS.forEach((t) => (factFilters[t] = q.filters.filter((x) => field[x.f].table === t)));

    const kept = [];
    visits.forEach((v) => {
      if (!visitFilters.every((x) => test(x, v[x.f]))) return;
      const mine = {};
      for (const t of facts) {
        mine[t] = v[t].filter((r) =>
          factFilters[t].every((x) => test(x, r[x.f])) &&
          speciesFilters.every((x) => test(x, r.species ? r.species[x.f] : UNKNOWN)) &&
          (q.joins[t + '-species'] !== 'only' || r.species));
        if (q.joins[t + '-header'] === 'only' && !mine[t].length) return;
      }
      kept.push([v, mine]);
    });

    const leaves = new Map();
    const cols = new Set();
    q.values.forEach((val, m) => {
      const f = field[val.f];
      const base = isSpecies(val.f) ? facts[0] : isFact(val.f) ? f.table : null;
      const speciesFact = base || facts[0];
      const factOf = (fid) => (isSpecies(fid) ? speciesFact : isFact(fid) ? field[fid].table : null);
      const need = [...new Set([...dims.map(factOf), base].filter(Boolean))];
      const dimFacts = new Set(dims.map(factOf).filter(Boolean));
      const read = (fid, v, rec) => {
        const t = factOf(fid);
        if (!t) return v[fid];
        const r = rec[t];
        return isSpecies(fid) ? (r.species ? r.species[fid] : UNKNOWN) : r[fid];
      };
      kept.forEach(([v, mine]) => {
        let combos = [{}];
        for (const t of need) {
          const list = mine[t].length ? mine[t] : dimFacts.has(t) ? [] : [null];
          combos = combos.flatMap((c) => list.map((r) => Object.assign({}, c, { [t]: r })));
        }
        combos.forEach((rec) => {
          const path = q.rows.map((d) => read(d, v, rec));
          const col = q.cols.length ? read(q.cols[0].f, v, rec) : TOTAL;
          const key = path.join('\u0001');
          let leaf = leaves.get(key);
          if (!leaf) leaves.set(key, (leaf = { path, cells: new Map() }));
          cols.add(col);
          let cell = leaf.cells.get(col);
          if (!cell) leaf.cells.set(col, (cell = []));
          const bag = cell[m] || (cell[m] = new Map());
          const src = base ? rec[base] : v;
          if (src) bag.set(src.id, isSpecies(val.f) ? (src.species ? src.species[val.f] : UNKNOWN) : src[val.f]);
        });
      });
    });

    const colKeys = q.cols.length
      ? [...cols].sort((a, b) => compareRaw(q.cols[0].f, a, b) * (q.cols[0].dir === 'desc' ? -1 : 1))
      : [];
    return { q: JSON.parse(JSON.stringify(q)), leaves: [...leaves.values()], colKeys, visitDims: !dims.some((d) => isFact(d) || isSpecies(d)) };
  }

  /* One number from a set of leaves. Records are counted once however many leaves they fall in. */
  function summarize(res, leaves, col, m) {
    const val = res.q.values[m];
    const f = field[val.f];
    const seen = new Map();
    let any = false;
    for (const leaf of leaves) {
      const lists = col === TOTAL ? leaf.cells.values() : [leaf.cells.get(col)];
      for (const cell of lists) {
        if (!cell || !cell[m]) continue;
        any = true;
        if (leaves.length === 1 && col !== TOTAL) return finish(cell[m], f, val.agg, any, res);
        cell[m].forEach((x, id) => seen.set(id, x));
      }
    }
    return finish(seen, f, val.agg, any, res);
  }
  function finish(bag, f, agg, any, res) {
    if (!any) return agg === 'count' || agg === 'sum' ? (res.visitDims ? null : 0) : null;
    if (agg === 'count') return f.type === 'id' ? bag.size : new Set(bag.values()).size;
    if (agg === 'sum') { let s = 0; bag.forEach((x) => (s += x)); return s; }
    if (!bag.size) return undefined;
    let s = 0; let lo = Infinity; let hi = -Infinity;
    bag.forEach((x) => { s += x; if (x < lo) lo = x; if (x > hi) hi = x; });
    return agg === 'avg' ? s / bag.size : agg === 'min' ? lo : hi;
  }

  /* Column list for the grid: key, heading, and which value it shows. */
  function columns(res) {
    const { q, colKeys } = res;
    const out = [];
    if (q.cols.length) {
      [...colKeys, TOTAL].forEach((c) => q.values.forEach((v, m) => {
        const label = c === TOTAL ? 'Total' : display(q.cols[0].f, c);
        out.push({ key: c + '|' + m, col: c, m, group: label, label: q.values.length > 1 ? valueShort(v) : label, name: q.values.length > 1 ? label + ' ' + valueShort(v) : label, total: c === TOTAL });
      }));
    } else {
      q.values.forEach((v, m) => out.push({ key: TOTAL + '|' + m, col: TOTAL, m, label: valueHeader(v), name: valueHeader(v) }));
    }
    return out;
  }

  /* Rows for the grid after search, column filters, sorting and closed groups. */
  function rows(res, view, search, closed) {
    const { q } = res;
    const cols = columns(res);
    const needle = search.trim().toLowerCase();
    const active = Object.entries(view.filters);
    const leafCache = new Map();
    const leafVal = (leaf, c) => {
      const k = leafCache.get(leaf) || leafCache.set(leaf, {}).get(leaf);
      return c.key in k ? k[c.key] : (k[c.key] = summarize(res, [leaf], c.col, c.m));
    };
    const shown = res.leaves.filter((leaf) => {
      const names = leaf.path.map((p, d) => display(q.rows[d], p).toLowerCase());
      if (needle && !names.some((n) => n.includes(needle))) return false;
      return active.every(([key, flt]) => {
        if (key === 'label') return names.some((n) => n.includes(flt.text.toLowerCase()));
        const c = cols.find((x) => x.key === key);
        if (!c) return true;
        const v = leafVal(leaf, c);
        if (v == null) return false;
        return flt.op === 'min' ? v >= flt.a : flt.op === 'max' ? v <= flt.a : +v.toFixed(field[q.values[c.m].f].digits || 0) === flt.a;
      });
    });

    const make = (leaves, extra) => {
      const vals = {};
      cols.forEach((c) => (vals[c.key] = leaves.length === 1 ? leafVal(leaves[0], c) : summarize(res, leaves, c.col, c.m)));
      return Object.assign({ vals, size: leaves.length }, extra);
    };
    const sortCol = cols.find((c) => c.key === view.sort.key);
    const dir = view.sort.dir === 'desc' ? -1 : 1;
    const out = [];
    const walk = (leaves, depth, prefix) => {
      const by = new Map();
      leaves.forEach((l) => {
        const p = l.path[depth];
        by.has(p) ? by.get(p).push(l) : by.set(p, [l]);
      });
      const nodes = [...by].map(([raw, ls]) => make(ls, {
        id: prefix + '\u0001' + raw, raw, depth, label: display(q.rows[depth], raw), group: depth < q.rows.length - 1, leaves: ls,
      }));
      nodes.sort((a, b) => {
        if (sortCol) {
          const x = a.vals[sortCol.key]; const y = b.vals[sortCol.key];
          if (x == null && y != null) return 1;
          if (y == null && x != null) return -1;
          if (x !== y && x != null) return (x - y) * dir;
          return compareRaw(q.rows[depth], a.raw, b.raw);
        }
        return compareRaw(q.rows[depth], a.raw, b.raw) * dir;
      });
      nodes.forEach((n) => {
        n.open = !closed.has(n.id);
        out.push(n);
        if (n.group && n.open) walk(n.leaves, depth + 1, n.id);
      });
    };
    if (q.rows.length) walk(shown, 0, '');
    const filtered = !!needle || active.length > 0;
    const total = make(shown, { id: 'total', isTotal: true, label: filtered ? 'Total Shown' : 'Total', depth: 0 });
    return { cols, rows: out, total, shown, filtered };
  }

  function format(res, m, v) {
    if (v == null) return '–';
    const val = res.q.values[m];
    const digits = val.agg === 'count' || val.agg === 'sum' ? 0 : field[val.f].digits;
    return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function emptyReason(res, c, v) {
    if (v !== null) return 'No ' + field[res.q.values[c.m].f].label.toLowerCase() + ' recorded';
    const only = connections(res.q).find((x) => res.q.joins[x.id] === 'only' && x.to === 'header');
    const at = c.col !== TOTAL && res.q.cols.length && field[res.q.cols[0].f].type === 'year' ? ' in ' + c.group : '';
    return only ? 'No survey visits with ' + TABLES[only.from].many + at : at ? 'Not surveyed' + at : 'No survey visits';
  }

  window.Engine = { run, rows, columns, summarize, format, emptyReason, display, distinct, connections, joins, usedFields, aggsFor, AGGS, valueLabel, valueHeader, valueShort, fmtDate, TOTAL, UNKNOWN, FACTS };
})();
