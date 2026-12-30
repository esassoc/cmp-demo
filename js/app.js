(function () {
  'use strict';
  const { TABLES, FIELDS, GROUPS, field } = window.CMP;
  const E = window.Engine;
  const icon = window.icon;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const main = $('#main');
  const say = (t) => { const el = $('#say'); el.textContent = ''; setTimeout(() => (el.textContent = t), 30); };
  const LIMIT = { rows: 3, cols: 1, values: 4 };
  const BOXES = { rows: 'Rows', cols: 'Columns', values: 'Values', filters: 'Filters' };
  const GLYPH = { rows: 'rows', cols: 'columns', values: 'values', filters: 'filter' };
  const today = () => E.fmtDate(new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10));

  /* ---------- Saved queries: kept for this browser tab only ---------- */
  const coho = { f: 'common', in: ['Coho Salmon'] };
  const years = (a, b) => ({ f: 'year', op: 'between', a, b });
  const VIEW = { sort: { key: 'label', dir: 'asc' }, filters: {} };
  const seed = (name, q, lastRun) => ({ id: slug(name), name, q: Object.assign({ rows: [], cols: [], values: [], filters: [], joins: {} }, q), view: clone(VIEW), lastRun });
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  const count = (f) => ({ f, agg: 'count' });
  const byYear = [{ f: 'year', dir: 'asc' }];
  const SEEDS = [
    seed('Coho Redds by Stream and Year', { rows: ['stream'], cols: byYear, values: [count('redd')], filters: [coho, years(2015, 2024)] }, '12/29/2026'),
    seed('Coho Redds and Survey Conditions by Stream', { rows: ['watershed', 'stream'], values: [count('redd'), count('visit'), { f: 'temp', agg: 'avg' }], filters: [coho, years(2015, 2024)] }, '12/28/2026'),
    seed('Coho Redds and Survey Visits by Watershed and Year', { rows: ['watershed', 'stream'], cols: byYear, values: [count('redd'), count('visit')], filters: [coho, years(2020, 2024)] }, '12/22/2026'),
  ];
  const STORE = 'cmp-demo-queries';
  const load = () => { try { return JSON.parse(sessionStorage.getItem(STORE)) || clone(SEEDS); } catch (e) { return clone(SEEDS); } };
  const store = (list) => { try { sessionStorage.setItem(STORE, JSON.stringify(list)); } catch (e) { /* storage is off */ } };

  /* ---------- State ---------- */
  const open = { header: true, location: true, redd: true, species: true, count: false, individual: false };
  const LANES = [['species'], E.FACTS, ['header'], ['location']];
  const START_TABLES = ['species', 'redd', 'header', 'location'];
  let tablesOpen = true;
  const drafts = {};
  let S = null;
  let grid = null;
  let pending = null;
  let drag = null;

  function newState(saved) {
    const s = saved
      ? { id: saved.id, name: saved.name, q: clone(saved.q), view: clone(saved.view), lastRun: saved.lastRun, tables: saved.tables }
      : { id: null, name: null, q: { rows: [], cols: [], values: [], filters: [], joins: {} }, view: clone(VIEW), lastRun: null };
    s.tables = (s.tables || START_TABLES).slice();
    Object.assign(s, { saved: saved ? { q: clone(s.q), view: clone(s.view) } : null, ran: null, res: null, search: '', closed: new Set(), timer: 0 });
    if (saved && s.q.values.length) { s.res = E.run(s.q); s.ran = clone(s.q); }
    return s;
  }
  const isEmpty = () => !E.usedFields(S.q).length;
  function status() {
    if (S.timer) return 'running';
    if (!S.q.values.length) return 'incomplete';
    if (!S.ran || !same(S.ran, S.q)) return 'changed';
    if (!S.saved || !same(S.saved, { q: S.q, view: S.view })) return 'unsaved';
    return 'clean';
  }

  /* ---------- Popovers ---------- */
  let pop = null;
  /* A press on the control that opened a popover closes it; the click that follows must not reopen it. */
  let justClosed = { key: null, at: 0 };
  let pressed = null;
  document.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('[data-k]'); const h = e.target.closest('.ag-header-cell'); const c = e.target.closest('.chip'); const cb = c && c.querySelector('[data-chip]');
    pressed = k ? k.dataset.k : h ? 'head:' + h.getAttribute('col-id') : cb ? cb.dataset.k : null;
  }, true);
  document.addEventListener('keydown', () => (pressed = null), true);
  function closePop() { if (pop) pop.el.hidePopover(); }
  function focusKey(k) {
    if (!k) return;
    if (k.startsWith('head:') && grid) { grid.setFocusedHeader(k.slice(5)); return; }
    const find = (x) => $(`[data-k="${CSS.escape(x)}"]`);
    const el = find(k) || find(k.replace(/^chip:/, 'x:'));
    if (el) el.focus();
  }
  function openPop(anchorKey, o) {
    if (justClosed.key === anchorKey && Date.now() - justClosed.at < 250) return null;
    closePop();
    hideToast();
    const anchor = o.at || $(`[data-k="${CSS.escape(anchorKey)}"]`);
    if (!anchor) return null;
    const el = document.createElement('div');
    el.className = 'pop ' + (o.cls || '');
    el.popover = 'auto';
    el.setAttribute('role', o.role || 'dialog');
    el.setAttribute('aria-label', o.label);
    el.innerHTML = o.html;
    document.body.append(el);
    const me = (pop = { el, back: anchorKey });
    el.addEventListener('beforetoggle', (e) => {
      if (e.newState !== 'closed') return;
      const inside = el.contains(document.activeElement) || document.activeElement === document.body;
      if (!me.force && pressed === anchorKey) justClosed = { key: anchorKey, at: Date.now() };
      if (pop === me) pop = null;
      setTimeout(() => {
        el.remove();
        if (o.onClose) o.onClose();
        if (inside || me.force) focusKey(me.back);
      }, 0);
    });
    el.showPopover();
    place(el, anchor.getBoundingClientRect(), o.side);
    if (o.onOpen) o.onOpen(el);
    const first = o.focus ? $(o.focus, el) : $('input:checked, input, select, button, a', el);
    if (first) first.focus(); else { el.tabIndex = -1; el.focus(); }
    if (o.role === 'menu') el.addEventListener('keydown', menuKeys);
    return el;
  }
  function place(el, a, side) {
    const w = el.offsetWidth; const h = el.offsetHeight;
    let x = side === 'right' ? a.right + 8 : side === 'end' ? a.right - w : a.left;
    let y = side === 'right' ? a.top - 24 : a.bottom + 4;
    if (side === 'right' && x + w > innerWidth - 8) { x = a.left; y = a.bottom + 4; }
    if (y + h > innerHeight - 8) y = side === 'right' ? innerHeight - 8 - h : a.top - 4 - h;
    if (y < 8) y = Math.max(8, Math.min(a.bottom + 4, innerHeight - 8 - h));
    el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    el.style.top = y + 'px';
  }
  function menuKeys(e) {
    const items = $$('[role^=menuitem]', e.currentTarget);
    const i = items.indexOf(document.activeElement);
    const go = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (go !== undefined) { e.preventDefault(); items[go].focus(); }
    if (e.key === 'Tab') { e.preventDefault(); closePop(); }
  }
  /* Runs an action from inside a popover, then puts focus where it belongs. */
  function finish(fn, back) {
    const me = pop;
    if (back && me) me.back = back;
    if (me) me.force = true;
    fn();
    if (pop === me) closePop();
  }

  const item = (o) => `<button type="button" role="${o.check === undefined ? 'menuitem' : o.radio ? 'menuitemradio' : 'menuitemcheckbox'}" tabindex="-1" data-do="${o.do}"${o.check === undefined ? '' : ` aria-checked="${!!o.check}"`}${o.off ? ' aria-disabled="true"' : ''}>${o.icon ? icon(o.icon) : ''}<span>${esc(o.label)}</span>${o.check ? icon('check', 14) : ''}</button>`;
  function openMenu(key, label, heading, items, act, side, o = {}) {
    openPop(key, {
      role: 'menu', cls: 'menu ' + (o.cls || ''), label, side,
      html: (heading ? `<div class="menu-head" aria-hidden="true">${esc(heading)}</div>` : '') + items.map((x) => (x === '-' ? '<hr role="separator">' : x.head ? `<div class="menu-head" role="presentation">${esc(x.head)}</div>` : item(x))).join(''),
      onOpen: (el) => el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-do]');
        if (!b) return;
        if (b.getAttribute('aria-disabled') !== 'true') act(b.dataset.do); else if (o.blocked) o.blocked(b.dataset.do);
      }),
    });
  }

  /* ---------- Messages: stay until the next action, so nobody has to race a timer ---------- */
  const listOf = (a) => (a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  let toastNow = null;
  function hideToast() { toastNow = null; const el = $('#toast'); if (el) { el.hidden = true; el.innerHTML = ''; } }
  function toast(kind, text, o = {}) {
    const el = $('#toast');
    if (!el) return;
    toastNow = o;
    el.innerHTML = `${icon('alert-' + kind, 24)}<p>${esc(text)}${o.undo ? ' <button type="button" data-undo>Undo</button>' : ''}</p><button type="button" class="icon" data-toast-close aria-label="Close message">${icon('close')}</button>`;
    el.hidden = false;
    say(text + (o.undo ? ' Undo is available.' : ''));
  }
  function undo() {
    const { undo: before, back } = toastNow;
    change(() => { S.q = before; }, 'Undone');
    focusKey(back);
  }
  function closeToast() { const back = toastNow && toastNow.back; hideToast(); focusKey(back || 'run'); }
  function refuse(box, f) {
    toast('warning', `${BOXES[box]} can hold ${LIMIT[box]} ${box === 'values' ? 'values' : 'fields'}. Remove one to add ${f ? field[f].label : 'another'}.`, { back: f ? 'plus:' + f : 'add:' + box });
  }

  /* ---------- Changing the query ---------- */
  function change(fn, message) { hideToast(); fn(S.q); syncTables(); render(); if (message) say(message); }
  /* A table the query needs is always on the canvas, and a join goes when either of its tables does. */
  function syncTables() {
    const need = new Set([...S.tables, ...E.usedFields(S.q).map((f) => field[f].table), ...E.connections(S.q).flatMap((c) => [c.from, c.to])]);
    S.tables = LANES.flat().filter((t) => need.has(t));
    const ids = E.joins(S.tables).map((c) => c.id);
    Object.keys(S.q.joins).forEach((k) => ids.includes(k) || delete S.q.joins[k]);
  }
  const full = (box) => box !== 'cols' && box !== 'filters' && S.q[box].length >= LIMIT[box];
  const inBox = (box, f) => S.q[box].some((x) => (x.f || x) === f);
  const chipKey = (box, i) => `chip:${box}:${i}`;

  /* Returns the focus key of the placed field. `from` is the chip being dragged from another box. */
  function add(box, f, at, from) {
    if (box === 'filters') { editFilter(f, S.q.filters.findIndex((x) => x.f === f), at); return null; }
    const list = S.q[box]; const label = field[f].label;
    const had = list.findIndex((x) => (x.f || x) === f);
    const agg = box === 'values' ? E.aggsFor(field[f]).find((a) => !list.some((v) => v.f === f && v.agg === a)) : null;
    if (had >= 0 && (box === 'values' ? !agg : box === 'cols' || at === undefined)) {
      toast('info', `${label} is already in ${BOXES[box]}.`, { back: chipKey(box, had) });
      return chipKey(box, had);
    }
    if ((had < 0 || box === 'values') && full(box)) { refuse(box, f); return null; }
    const before = clone(S.q);
    const other = { rows: 'cols', cols: 'rows' }[box];
    const moved = !from && other && inBox(other, f);
    const out = box === 'cols' && list.length ? field[list[0].f].label : '';
    let i = at === undefined ? list.length : at;
    change((q) => {
      if (from) q[from.box].splice(from.i, 1);
      if (box === 'rows') {
        q.cols = q.cols.filter((c) => c.f !== f);
        if (had >= 0) { q.rows.splice(had, 1); if (i > had) i--; }
        q.rows.splice(i, 0, f);
      } else if (box === 'cols') {
        q.rows = q.rows.filter((r) => r !== f);
        q.cols = [{ f, dir: 'asc' }]; i = 0;
      } else q.values.splice(i, 0, { f, agg });
    }, `${label} added to ${BOXES[box]}`);
    if (moved || out) {
      toast('info', moved
        ? `${label} moved from ${BOXES[other]} to ${BOXES[box]}${out ? `, replacing ${out}` : ''}.`
        : `${label} replaced ${out}. Columns can hold 1 field.`, { undo: before, back: out ? chipKey('cols', 0) : 'plus:' + f });
    }
    return chipKey(box, i);
  }
  function remove(box, i) {
    const f = S.q[box][i].f || S.q[box][i];
    change((q) => q[box].splice(i, 1), `${field[f].label} removed from ${BOXES[box]}`);
    focusKey(S.q[box].length ? `x:${box}:${Math.min(i, S.q[box].length - 1)}` : `add:${box}`);
  }
  function move(box, i, by) {
    change((q) => { const [x] = q[box].splice(i, 1); q[box].splice(i + by, 0, x); }, `Moved to position ${i + by + 1} of ${S.q[box].length}`);
  }
  const dirWords = (f) => (['year', 'date'].includes(field[f].type) ? ['Oldest First', 'Newest First'] : field[f].type === 'num' ? ['Smallest First', 'Largest First'] : ['A to Z', 'Z to A']);

  function filterText(x) {
    const f = field[x.f]; const name = f.label; const unit = f.unit ? ' ' + f.unit : '';
    if (x.in) {
      const l = x.in.map((v) => E.display(x.f, v));
      return `${name}: ${l.length < 3 ? l.join(' or ') : `${l[0]} or ${l.length - 1} others`}`;
    }
    if (x.op === 'between') return x.a === x.b ? `${name}: ${E.display(x.f, x.a)}` : `${name}: ${E.display(x.f, x.a)} to ${E.display(x.f, x.b)}`;
    return `${name}: ${{ min: 'at least ', max: 'at most ', eq: '' }[x.op]}${x.a}${unit}`;
  }

  /* ---------- Run and save ---------- */
  function run() {
    if (status() !== 'changed') return;
    hideToast();
    S.timer = setTimeout(() => {
      const s = S;
      s.timer = 0;
      const lastRow = (r) => r && r.q.rows[r.q.rows.length - 1];
      const oldCols = (R && R.cols) || []; const oldRow = lastRow(s.res);
      s.res = E.run(s.q);
      s.ran = clone(s.q);
      s.lastRun = today();
      if (oldRow !== lastRow(s.res)) s.search = '';
      s.closed = new Set();
      const keys = E.columns(s.res).map((c) => c.key).concat('label');
      const goneSort = !keys.includes(s.view.sort.key); const goneFilters = Object.keys(s.view.filters).filter((k) => !keys.includes(k));
      const gone = [...new Set([...(goneSort ? [s.view.sort.key] : []), ...goneFilters])].map((k) => (oldCols.find((c) => c.key === k) || {}).name).filter(Boolean);
      if (!keys.includes(s.view.sort.key)) s.view.sort = clone(VIEW.sort);
      Object.keys(s.view.filters).forEach((k) => keys.includes(k) || delete s.view.filters[k]);
      const kept = load(); const mine = kept.find((x) => x.id === s.id);
      if (mine && same(mine.q, s.q)) { mine.lastRun = s.lastRun; store(kept); }
      render();
      say(`Query finished. ${totals().join('. ')}`);
      if (gone.length) toast('info', `${listOf(gone)} ${gone.length > 1 ? 'are' : 'is'} not in the new results. ${goneSort && goneFilters.length ? 'Sort and filter' : goneSort ? 'Sort' : 'Filter'} cleared.`, { back: 'run' });
    }, 600);
    render();
    say('Running');
  }
  function stop() { clearTimeout(S.timer); S.timer = 0; render(); say('Stopped'); }

  function suggestName() {
    const q = S.q;
    const by = [...q.rows, ...q.cols.map((c) => c.f)].map((f) => field[f].label);
    const what = listOf(q.values.map((v) => E.valueShort(v).replace(/ \(.*\)$/, '')));
    return what ? what + (by.length ? ' by ' + listOf(by) : '') : '';
  }
  function save() {
    if (['clean', 'running'].includes(status()) || (!S.id && isEmpty())) return;
    if (S.id) return write(S.id, S.name);
    const d = openDialog('small', 'Save Query',
      `<div><label class="label" for="qname">Query Name</label><input class="input" id="qname" autocomplete="off" aria-describedby="qerr" value="${esc(suggestName())}"><p class="err" id="qerr" role="alert"></p></div>`,
      'Save', 'save');
    const input = $('#qname', d);
    input.select();
    d.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      const err = !name ? 'Enter a name for this query' : load().some((x) => x.id === slug(name)) ? 'Another saved query has this name' : !slug(name) ? 'Use letters or numbers in the name' : '';
      $('#qerr', d).textContent = err;
      input.setAttribute('aria-invalid', String(!!err));
      if (err) return input.focus();
      write(slug(name), name);
      d.close();
    });
  }
  function write(id, name) {
    const list = load();
    const rec = { id, name, q: clone(S.q), view: clone(S.view), lastRun: S.lastRun, tables: S.tables.slice() };
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) list.push(rec); else list[i] = rec;
    store(list);
    if (!S.id) {
      delete drafts.new;
      drafts[id] = S;
      history.replaceState(null, '', '#/queries/' + id);
    }
    Object.assign(S, { id, name, saved: { q: clone(S.q), view: clone(S.view) } });
    title(name);
    $('h1').textContent = name;
    S.demo = null;
    render();
    toast('success', 'Query saved.', { back: 'save' });
  }

  /* ---------- Dialogs ---------- */
  function openDialog(cls, heading, body, ok, backKey, off) {
    const d = document.createElement('dialog');
    d.className = cls;
    d.setAttribute('aria-labelledby', 'dlg-title');
    d.innerHTML = `<form method="dialog" novalidate><div class="m-head"><h2 id="dlg-title">${esc(heading)}</h2><button type="button" data-close aria-label="Close">${icon('close', 24)}</button></div><div class="m-body">${body}</div><div class="m-foot actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn fill" id="dlg-ok"${off ? ' aria-disabled="true"' : ''}>${ok}</button></div></form>`;
    document.body.append(d);
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); focusKey(backKey); });
    d.showModal();
    return d;
  }

  /* ---------- Tables on the canvas ---------- */
  const showCanvas = () => { if (!tablesOpen) { tablesOpen = true; render(); } };
  function addTable(t) {
    showCanvas();
    change(() => S.tables.push(t), `${TABLES[t].label} added`);
    focusKey('card:' + t);
    toCard(t);
  }
  /* Survey Visits joins everything else, and species are read through redds, so those stay. */
  const canRemove = (t) => t !== 'header' && !(t === 'redd' && S.tables.includes('species'));
  function removeTable(t) {
    const before = clone(S.q); const mine = (x) => field[x.f || x].table === t;
    const n = new Set(E.usedFields(S.q).filter(mine)).size;
    change((q) => {
      S.tables = S.tables.filter((x) => x !== t);
      Object.keys(BOXES).forEach((b) => (q[b] = q[b].filter((x) => !mine(x))));
    }, `${TABLES[t].label} removed`);
    focusKey('add-table');
    if (n) toast('info', `${TABLES[t].label} removed, with ${n} ${n > 1 ? 'fields' : 'field'} from the query.`, { undo: before, back: 'card:' + t });
  }
  const spare = () => GROUPS.filter((t) => !S.tables.includes(t));
  function openAddTable() {
    if (spare().length) openMenu('add-table', 'Add Table', '', spare().map((t) => ({ do: t, icon: 'table', label: TABLES[t].label })), (t) => finish(() => addTable(t), 'card:' + t), 'end');
  }
  function toCard(t) {
    const box = $('#canvas'); const c = $(`.card[data-table=${t}]`);
    if (box && c) box.scrollTo({ top: c.offsetTop - 20, left: c.offsetLeft - (box.clientWidth - c.offsetWidth) / 2 });
  }

  const joinName = (l) => `${TABLES[l.from].label} to ${TABLES[l.to].label}`;
  function joinWords(l) {
    if (l.to === 'header') return ['Include all survey visits', `Include only survey visits with ${TABLES[l.from].many}`];
    if (l.to === 'location') return ['Include all survey visits', 'Include only survey visits with a location'];
    return [`Include all ${TABLES[l.from].many}`, `Include only ${TABLES[l.from].many} with a species`];
  }
  function openJoin(id) {
    showCanvas();
    const l = E.joins(S.tables).find((x) => x.id === id);
    if (!l) return;
    const w = joinWords(l); const only = S.q.joins[id] === 'only';
    const light = (on) => $$(`[data-join="${id}"]`).forEach((x) => x.classList.toggle('on', on));
    const el = openPop('join:' + id, {
      cls: 'wide', label: joinName(l) + ' join',
      html: `<fieldset><legend>${joinName(l)}</legend><p class="muted">Matched on ${l.key}</p>${w.map((t, i) => `<label class="choice"><input type="radio" name="join" value="${i ? 'only' : 'all'}"${only === !!i ? ' checked' : ''}><span>${t}</span></label>`).join('')}</fieldset><div class="actions"><button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn fill" data-apply>Apply</button></div>`,
      onClose: () => light(false),
    });
    if (!el) return;
    light(true);
    const apply = () => {
      const now = $('input:checked', el).value === 'only';
      finish(() => { if (now !== only) change((q) => { if (now) q.joins[id] = 'only'; else delete q.joins[id]; }, 'Join changed'); });
    };
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); apply(); } });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) closePop(); if (e.target.closest('[data-apply]')) apply(); });
  }

  /* ---------- Filters on fields ---------- */
  function editFilter(f, i, at) {
    const F = field[f]; const old = i >= 0 ? S.q.filters[i] : null;
    if (!old) { pending = { f, at: at === undefined ? S.q.filters.length : at }; render(); }
    const key = old ? chipKey('filters', i) : chipKey('filters', 'new');
    const list = E.distinct(f);
    let body;
    if (F.type === 'year' || F.type === 'date') {
      const a = old ? old.a : list[0]; const b = old ? old.b : list[list.length - 1];
      const ctl = (id, label, v) => `<div><label class="label" for="${id}">${label}</label>${F.type === 'date'
        ? `<input class="input" type="date" id="${id}" value="${v}" min="${list[0]}" max="${list[list.length - 1]}">`
        : `<select class="select" id="${id}">${list.map((y) => `<option${y === v ? ' selected' : ''}>${y}</option>`).join('')}</select>`}</div>`;
      body = `<div class="pair">${ctl('fa', 'From', a)}${ctl('fb', 'To', b)}</div>`;
    } else if (F.type === 'num') {
      const op = old ? old.op : 'min';
      body = `<div class="pair op"><select class="select" id="fop" aria-label="Comparison">${[['min', 'At least'], ['max', 'At most'], ['eq', 'Equal to']].map(([v, l]) => `<option value="${v}"${v === op ? ' selected' : ''}>${l}</option>`).join('')}</select><input class="input" id="fa" inputmode="decimal" autocomplete="off" aria-label="${esc(F.label)}${F.unit ? ` (${F.unit})` : ''}" value="${old ? old.a : ''}"></div>`;
    } else {
      const long = list.length > 8;
      body = (long ? `<label class="search">${icon('search')}<input class="input" type="search" id="ffind" placeholder="Search ${esc(F.plural.toLowerCase())}" aria-label="Search ${esc(F.plural.toLowerCase())}"></label>` : '') +
        `<div class="checks" role="group" aria-label="${esc(F.label)}">${list.slice(0, 400).map((v, n) => `<label class="choice"><input type="checkbox" value="${n}"${old && old.in && old.in.includes(v) ? ' checked' : ''}><span>${esc(E.display(f, v))}</span>${F.codes ? `<span>${esc(v)}</span>` : ''}</label>`).join('')}</div>`;
    }
    const el = openPop(key, {
      cls: 'wide', label: `${F.label} filter`, focus: '.search input, .checks input, select, input',
      html: `<h2>${esc(F.label)}</h2><p>${esc(F.desc)}</p>${body}${facts(F)}<div class="actions"><a href="#/dictionary/${f}">Open in Data Dictionary</a><button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn fill" data-apply>Apply</button></div>`,
      onClose: () => { if (pending && pending.f === f) { pending = null; render(); focusKey('add:filters'); } },
    });
    if (!el) { pending = null; render(); return; }
    const read = () => {
      if (F.type === 'year' || F.type === 'date') {
        let a = $('#fa', el).value; let b = $('#fb', el).value;
        if (!a || !b) return null;
        if (F.type === 'year') { a = +a; b = +b; }
        return { f, op: 'between', a: a < b ? a : b, b: a < b ? b : a };
      }
      if (F.type === 'num') { const v = $('#fa', el).value.trim(); return v === '' || isNaN(v) ? null : { f, op: $('#fop', el).value, a: +v }; }
      const on = $$('.checks input:checked', el).map((c) => list[+c.value]);
      return on.length ? { f, in: on } : null;
    };
    const check = () => $('[data-apply]', el).setAttribute('aria-disabled', String(!read()));
    check();
    el.addEventListener('input', (e) => {
      if (e.target.id === 'ffind') { const n = e.target.value.toLowerCase(); $$('.checks label', el).forEach((l) => (l.hidden = !l.textContent.toLowerCase().includes(n))); }
      check();
    });
    const apply = () => {
      const x = read();
      if (!x) return;
      const to = old ? i : pending.at;
      finish(() => { pending = null; change((q) => q.filters.splice(to, old ? 1 : 0, x), `Filter added: ${filterText(x)}`); }, chipKey('filters', to));
    };
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input, select')) { e.preventDefault(); apply(); } });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) closePop(); if (e.target.closest('[data-apply]')) apply(); });
  }

  const facts = (F) => `<dl>${[['Database name', F.db], ['Table', `${TABLES[F.table].label} (${TABLES[F.table].db})`], F.from ? ['Values from', F.from] : ['Format', F.format], F.units ? ['Units', F.units] : null].filter(Boolean).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
  function openDefinition(f) {
    const F = field[f]; const row = $(`.field[data-f="${f}"]`);
    row.classList.add('open');
    openPop('info:' + f, {
      label: F.label + ' definition', side: 'right', at: row, focus: 'a',
      html: `<h2>${esc(F.label)}</h2><p>${esc(F.desc)}</p>${facts(F)}<p><a href="#/dictionary/${f}">Open in Data Dictionary</a></p>`,
      onClose: () => { const r = $(`.field[data-f="${f}"]`); if (r) r.classList.remove('open'); },
    });
  }

  function openFieldMenu(f) {
    openMenu('plus:' + f, 'Add ' + field[f].label + ' to', 'Add to', Object.keys(BOXES).map((b) => ({ do: b, icon: GLYPH[b], label: BOXES[b], check: inBox(b, f), off: !inBox(b, f) && full(b) })), (box) => {
      const has = inBox(box, f);
      if (box === 'filters' && !has) { finish(() => {}, null); setTimeout(() => add('filters', f), 20); return; }
      finish(() => {
        if (has) change((q) => (q[box] = q[box].filter((x) => (x.f || x) !== f)), `${field[f].label} removed from ${BOXES[box]}`);
        else add(box, f);
      });
    }, undefined, { blocked: (box) => finish(() => refuse(box, f)) });
  }

  function openPicker(box) {
    if (full(box)) return refuse(box);
    const shut = new Set(GROUPS.filter((g) => !open[g]));
    const list = (needle) => groupList(needle, (f) => `<button type="button" class="pick" data-pick="${f.id}"><span class="cut">${esc(f.label)}</span>${E.usedFields(S.q).includes(f.id) ? '<span class="dot"></span><span class="sr">, in use</span>' : ''}</button>`, (g) => !shut.has(g), 'data-pg');
    const el = openPop('add:' + box, {
      cls: 'picker', side: 'end', label: `Add a field to ${BOXES[box]}`,
      html: `<label class="search">${icon('search')}<input class="input" type="search" placeholder="Search fields" aria-label="Search fields"></label><div class="list">${list('')}</div>`,
    });
    if (!el) return;
    const input = $('input', el);
    const draw = () => ($('.list', el).innerHTML = list(input.value));
    input.addEventListener('input', draw);
    el.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const all = [input, ...$$('.list button', el)];
      const to = all[all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
      e.preventDefault();
      if (to) to.focus();
    });
    el.addEventListener('click', (e) => {
      const g = e.target.closest('[data-pg]');
      if (g) { const id = g.dataset.pg; shut.has(id) ? shut.delete(id) : shut.add(id); draw(); $(`[data-pg="${id}"]`, el).focus(); return; }
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      const f = b.dataset.pick;
      if (box === 'filters') { finish(() => {}, null); setTimeout(() => add(box, f), 20); return; }
      finish(() => { const k = add(box, f); if (k && pop) pop.back = k; });
    });
  }

  function openChip(box, i) {
    const key = chipKey(box, i);
    if (box === 'filters') return editFilter(S.q.filters[i].f, i);
    const n = S.q[box].length; const items = [];
    if (box === 'cols') { const c = S.q.cols[0]; dirWords(c.f).forEach((w, d) => items.push({ do: d ? 'desc' : 'asc', label: w, check: (c.dir === 'desc') === !!d, radio: true })); }
    if (box === 'values') { const v = S.q.values[i]; E.aggsFor(field[v.f]).forEach((a) => items.push({ do: a, label: E.AGGS[a].menu, radio: true, check: v.agg === a, off: v.agg !== a && S.q.values.some((x) => x.f === v.f && x.agg === a) })); }
    if (n > 1) { if (items.length) items.push('-'); items.push({ do: 'up', label: 'Move Up', off: i === 0 }, { do: 'down', label: 'Move Down', off: i === n - 1 }); }
    openMenu(key, 'Options', '', items, (what) => {
      if (what === 'up' || what === 'down') { const by = what === 'up' ? -1 : 1; finish(() => move(box, i, by), chipKey(box, i + by)); return; }
      finish(() => change((q) => { if (box === 'cols') q.cols[0].dir = what; else q.values[i].agg = what; }));
    }, 'end');
    const el = $(`.chip[data-box="${box}"][data-i="${i}"]`);
    if (el && pop) place(pop.el, el.getBoundingClientRect(), 'end');
  }

  /* ---------- Sort and filter on result columns ---------- */
  function openColumn(c, at) {
    const text = c.key === 'label'; const s = S.view.sort; const flt = S.view.filters[c.key];
    const words = text ? [['asc', 'A to Z'], ['desc', 'Z to A']] : [['desc', 'Largest first'], ['asc', 'Smallest first']];
    const el = openPop('head:' + c.key, {
      cls: 'w300', side: 'end', at, label: `Sort and filter ${c.name}`, focus: 'input:checked, input',
      html: `<fieldset><legend>Sort by ${esc(c.name)}</legend>${words.map(([v, l]) => `<label class="choice"><input type="radio" name="sort" value="${v}"${s.key === c.key && s.dir === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</fieldset><div class="rule"></div>
        <fieldset><legend>Filter by ${esc(c.name)}</legend>${text
          ? `<input class="input" id="cv" autocomplete="off" aria-label="Contains" placeholder="Contains" value="${flt ? esc(flt.text) : ''}">`
          : `<div class="pair op"><select class="select" id="cop" aria-label="Comparison">${[['min', 'At least'], ['max', 'At most'], ['eq', 'Equal to']].map(([v, l]) => `<option value="${v}"${flt && flt.op === v ? ' selected' : ''}>${l}</option>`).join('')}</select><input class="input" id="cv" inputmode="decimal" autocomplete="off" aria-label="Number" value="${flt ? flt.a : ''}"></div>`}</fieldset>
        <div class="actions"><button type="button" class="btn" data-clear>Clear</button><button type="button" class="btn fill" data-apply>Apply</button></div>`,
    });
    if (!el) return;
    const apply = (clear) => finish(() => {
      const v = clear ? '' : $('#cv', el).value.trim(); const r = $('input[name=sort]:checked', el);
      if (clear) { if (S.view.sort.key === c.key) S.view.sort = clone(VIEW.sort); } else if (r) S.view.sort = { key: c.key, dir: r.value };
      if (v === '' || (!text && isNaN(v))) delete S.view.filters[c.key];
      else S.view.filters[c.key] = text ? { text: v } : { op: $('#cop', el).value, a: +v };
      render();
      say(totals().join('. '));
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input, select')) { e.preventDefault(); apply(false); } });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-clear]')) apply(true); if (e.target.closest('[data-apply]')) apply(false); });
  }
  function sortBy(c) {
    const s = S.view.sort;
    const first = c.key === 'label' ? 'asc' : 'desc';
    S.view.sort = { key: c.key, dir: s.key === c.key ? (s.dir === 'asc' ? 'desc' : 'asc') : first };
    render();
    say(`Sorted by ${c.name}, ${S.view.sort.dir === 'asc' ? 'ascending' : 'descending'}`);
  }

  function openExport() {
    if (exportOff()) return;
    const f = S.res.q.rows.length ? field[S.res.q.rows[S.res.q.rows.length - 1]] : null;
    const n = counts();
    const pick = f && n.shown < n.all;
    const radio = (name, v, l, on) => `<label class="choice"><input type="radio" name="${name}" value="${v}"${on ? ' checked' : ''}><span>${l}</span></label>`;
    const el = openPop('export', {
      cls: 'w300', label: 'Export',
      html: `<fieldset><legend>Format</legend>${radio('fmt', 'csv', 'CSV (.csv)', true)}${radio('fmt', 'xlsx', 'Excel (.xlsx)')}${radio('fmt', 'txt', 'Text (.txt)')}</fieldset>${pick ? `<div class="rule"></div><fieldset><legend>${esc(f.plural)}</legend>${radio('which', 'shown', n.shown + ' shown', true)}${radio('which', 'all', 'All ' + n.all)}</fieldset>` : ''}<div class="actions"><button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn fill" data-go>Export</button></div>`,
    });
    if (!el) return;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) closePop();
      if (!e.target.closest('[data-go]')) return;
      const all = pick && $('input[name=which]:checked', el).value === 'all';
      const fmt = $('input[name=fmt]:checked', el).value;
      finish(() => { window.Exporter.save(S.name || suggestName(), fmt, exportTable(all)); say('Exported'); });
    });
  }
  function exportTable(all) {
    const r = E.rows(S.res, all ? { sort: S.view.sort, filters: {} } : S.view, all ? '' : S.search, new Set());
    const q = S.res.q;
    const num = (c, v) => (v == null ? null : +v.toFixed(field[q.values[c.m].f].digits || 0));
    const head = [...q.rows.map((f) => field[f].label), ...r.cols.map((c) => c.name)];
    const lines = q.rows.length ? r.rows.filter((x) => !x.group).map((x) => [...x.leaves[0].path.map((p, d) => (field[q.rows[d]].type === 'num' || field[q.rows[d]].type === 'year' ? p : E.display(q.rows[d], p))), ...r.cols.map((c) => num(c, x.vals[c.key]))]) : [r.cols.map((c) => num(c, r.total.vals[c.key]))];
    return [head, ...lines];
  }

  /* ---------- Drawing ---------- */
  function groupList(needle, row, isOpen, attr) {
    const n = needle.trim().toLowerCase();
    const out = GROUPS.map((g) => {
      const list = FIELDS.filter((f) => f.table === g && (!n || f.label.toLowerCase().includes(n) || TABLES[g].label.toLowerCase().includes(n)));
      if (n && !list.length) return '';
      const on = !!n || isOpen(g);
      return `<div><h3><button type="button" class="group-btn" ${attr}="${g}" data-k="${attr}:${g}" aria-expanded="${on}">${icon('caretDown', 18).replace('class="', 'class="caret ')}<span>${TABLES[g].label}</span></button></h3>${on ? `<ul>${list.map((f) => `<li>${row(f)}</li>`).join('')}</ul>` : ''}</div>`;
    }).join('');
    return out || '<p class="none muted">No fields match</p>';
  }
  function marked(label, n) {
    const i = n ? label.toLowerCase().indexOf(n) : -1;
    return i < 0 ? esc(label) : `${esc(label.slice(0, i))}<mark>${esc(label.slice(i, i + n.length))}</mark>${esc(label.slice(i + n.length))}`;
  }
  function drawTables() {
    const used = new Set(E.usedFields(S.q)); const n = $('#ffield').value.trim().toLowerCase();
    $('#tables').classList.toggle('shut', !tablesOpen);
    $('[data-shut]').setAttribute('aria-expanded', String(tablesOpen));
    $('[data-add-table]').setAttribute('aria-disabled', String(!spare().length));
    const row = (f) => `<li><div class="field" draggable="true" data-f="${f.id}">${icon('grip')}<span class="cut">${marked(f.label, n)}</span>${used.has(f.id) ? '<span class="dot"></span><span class="sr">In use</span>' : ''}<span class="icons"><button type="button" class="icon info" data-info="${f.id}" data-k="info:${f.id}" aria-label="About ${esc(f.label)}">${icon('info')}</button><button type="button" class="icon" data-plus="${f.id}" data-k="plus:${f.id}" aria-haspopup="menu" aria-label="Add ${esc(f.label)}">${icon('plus', 14)}</button></span></div></li>`;
    const card = (t) => {
      const list = FIELDS.filter((f) => f.table === t); const lead = TABLES[t].fact && list[0].type === 'id' ? 1 : 0;
      const ids = Object.entries(TABLES[t].ids).map(([k, kind]) => `<li class="idrow" data-id="${k}">${icon(kind)}<span class="cut">${marked(k, n)}</span></li>`);
      return `<section class="card" data-table="${t}" aria-labelledby="t-${t}"><div class="card-head" tabindex="-1" data-k="card:${t}">${icon('table')}<h3 id="t-${t}" class="grow cut">${marked(TABLES[t].label, n)}</h3>${canRemove(t) ? `<button type="button" class="icon" data-drop-table="${t}" data-k="drop:${t}" aria-label="Remove ${TABLES[t].label}">${icon('close', 18)}</button>` : ''}</div><ul>${[...list.slice(0, lead).map(row), ...ids, ...list.slice(lead).map(row)].join('')}</ul></section>`;
    };
    const lanes = LANES.map((l) => l.filter((t) => S.tables.includes(t))).filter((l) => l.length);
    $('#canvas').innerHTML = `<div class="board"><svg class="lines" aria-hidden="true" focusable="false"></svg><div class="lanes">${lanes.map((l) => `<div class="lane">${l.map(card).join('')}</div>`).join('')}</div><ul class="joins" aria-label="Joins">${E.joins(S.tables).map((l) => {
      const only = S.q.joins[l.id] === 'only';
      return `<li><button type="button" class="join${only ? ' only' : ''}" data-join="${l.id}" data-k="join:${l.id}" aria-haspopup="dialog" aria-label="${l.key}, ${joinName(l)}, ${joinWords(l)[only ? 1 : 0].toLowerCase()}" title="${joinWords(l)[only ? 1 : 0]}">${only ? icon('filter', 14) : ''}${marked(l.key, n)}</button></li>`;
    }).join('')}</ul></div>`;
    const out = n ? spare().filter((t) => TABLES[t].label.toLowerCase().includes(n) || FIELDS.some((f) => f.table === t && f.label.toLowerCase().includes(n))) : [];
    $('#fhint').innerHTML = out.length ? `<span>Also in</span>${out.map((t) => `<button type="button" class="linkbtn" data-hint="${t}">${icon('plus', 14)}${TABLES[t].label}</button>`).join('')}` : n && !$('#canvas mark') ? '<span class="muted">No fields match</span>' : '';
    drawLines();
  }
  /* Joins run from ID row to ID row. The first table in a lane gets its label mid-line, the ones under it get theirs beside their own row. */
  function drawLines() {
    const board = $('.board');
    if (!board || !tablesOpen) return;
    const o = board.getBoundingClientRect(); const ends = new Map(); let lines = '';
    const at = (t, key) => { const c = $(`.card[data-table=${t}]`); const r = $(`[data-id="${key}"]`, c).getBoundingClientRect(); const b = c.getBoundingClientRect(); return { l: b.left - o.left, r: b.right - o.left, y: Math.round(r.top + r.height / 2 - o.top) + 0.5 }; };
    E.joins(S.tables).forEach((l) => {
      const many = at(l.from, l.key); const one = at(l.to, l.key);
      const right = one.l > many.l; const [x1, x2] = right ? [many.r, one.l] : [many.l, one.r];
      const mid = Math.round((x1 + x2) / 2) + 0.5; const d = `M${x1} ${many.y}H${mid}V${one.y}H${x2}`;
      lines += `<path class="hit" data-join="${l.id}" d="${d}"/><path class="line" data-join="${l.id}" d="${d}"/>`;
      const end = (x, y, sign, toRight) => ends.set(x + '|' + y, `<text x="${x + (toRight ? 6 : -6)}" y="${y - 6}" text-anchor="${toRight ? 'start' : 'end'}"${sign === '∞' ? ' class="many"' : ''}>${sign}</text>`);
      end(x1, many.y, '∞', right); end(x2, one.y, '1', !right);
      const under = TABLES[l.from].fact && S.tables.filter((t) => TABLES[t].fact).indexOf(l.from) > 0;
      const b = $(`.join[data-join="${l.id}"]`);
      b.style.left = mid + 'px'; b.style.top = (under ? many.y : (many.y + one.y) / 2) + 'px';
    });
    $('.lines').innerHTML = lines + [...ends.values()].join('');
  }
  function chip(box, i, f, label, caret, extra) {
    return `<li class="chip ${extra || ''}" draggable="true" data-box="${box}" data-i="${i}">${icon('grip')}<span class="name grow"><span class="cut" title="${esc(label)}">${esc(label)}</span><small class="cut">${TABLES[field[f].table].label}</small></span>${caret ? `<button type="button" class="icon" data-chip data-k="${chipKey(box, i)}" aria-haspopup="${box === 'filters' ? 'dialog' : 'menu'}" aria-label="Options for ${esc(label)}">${icon('caretDown', 18)}</button>` : ''}<button type="button" class="icon" data-x data-k="x:${box}:${i}" aria-label="Remove ${esc(label)}">${icon('close', 18)}</button></li>`;
  }
  function drawQuery() {
    const q = S.q;
    const chips = {
      rows: q.rows.map((f, i) => chip('rows', i, f, field[f].label, q.rows.length > 1)),
      cols: q.cols.map((c, i) => chip('cols', i, c.f, `${field[c.f].label}, ${dirWords(c.f)[c.dir === 'desc' ? 1 : 0]}`, true)),
      values: q.values.map((v, i) => chip('values', i, v.f, E.valueLabel(v), E.aggsFor(field[v.f]).length > 1 || q.values.length > 1)),
      filters: q.filters.map((x, i) => chip('filters', i, x.f, filterText(x), true)),
    };
    if (pending) chips.filters.splice(pending.at, 0, chip('filters', 'new', pending.f, field[pending.f].label, true, 'open'));
    $('#query').innerHTML = Object.keys(BOXES).map((b) => `<section aria-labelledby="b-${b}"><div class="box-head">${icon(GLYPH[b])}<h2 id="b-${b}">${BOXES[b]}</h2><button type="button" class="add" data-add="${b}" data-k="add:${b}" aria-haspopup="dialog" aria-label="Add to ${BOXES[b]}"${full(b) ? ' aria-disabled="true"' : ''}>${icon('plus', 14)}Add</button></div><ul class="drop" data-drop="${b}">${chips[b].join('') || '<li class="drop-empty">Drop a field here</li>'}</ul></section>`).join('');
  }
  function drawFoot() {
    const st = status();
    const text = { running: 'Running', incomplete: 'Add a value to run', changed: S.ran ? 'Changes not run' : 'Not run', unsaved: 'Not saved', clean: 'Last run ' + (S.lastRun || '') }[st];
    const runOn = st === 'changed'; const saveOn = !['running', 'clean'].includes(st) && !(!S.id && isEmpty());
    $('#qfoot').innerHTML = `${st === 'running' ? '<button type="button" class="btn" data-stop data-k="run">Stop</button>' : `<button type="button" class="btn${runOn ? ' fill' : ''}" data-run data-k="run" aria-disabled="${!runOn}">Run</button>`}<button type="button" class="btn" data-save data-k="save" aria-disabled="${!saveOn}">Save</button><span class="status${['clean', 'running'].includes(st) ? ' muted' : ''}">${text}</span>`;
  }

  let R = null;
  const stale = () => ['running', 'incomplete', 'changed'].includes(status());
  const exportOff = () => !S.res || stale() || !R || (S.res.q.rows.length && !R.shown.length);
  function counts() {
    const last = S.res.q.rows.length - 1;
    const n = (l) => new Set(l.map((x) => x.path[last])).size;
    return { shown: n(R.shown), all: n(S.res.leaves) };
  }
  function totals() {
    if (!S.res || !R) return [];
    const { q } = S.res; const out = [];
    if (q.rows.length) { const n = counts(); const p = field[q.rows[q.rows.length - 1]].plural; out.push(R.filtered ? `${p}: ${n.shown.toLocaleString('en-US')} of ${n.all.toLocaleString('en-US')}` : `Total ${p}: ${n.all.toLocaleString('en-US')}`); }
    const m = q.values.findIndex((v) => v.agg === 'count' || v.agg === 'sum');
    if (m >= 0) {
      const all = E.format(S.res, m, E.summarize(S.res, S.res.leaves, E.TOTAL, m)); const now = E.format(S.res, m, E.summarize(S.res, R.shown, E.TOTAL, m) || 0);
      out.push(R.filtered ? `${E.valueShort(q.values[m])}: ${now} of ${all}` : `Total ${E.valueShort(q.values[m])}: ${all}`);
    }
    return out;
  }
  function drawResults() {
    const body = $('#rbody'); const bar = $('#rbar');
    if (!S.res) {
      R = null; bar.hidden = true;
      if (grid) { grid.destroy(); grid = null; }
      const starts = [count('redd'), count('visit'), { f: 'temp', agg: 'avg' }];
      body.className = 'results-body';
      body.innerHTML = S.timer ? '<div class="blank"><p>Running</p></div>' : S.q.values.length
        ? '<div class="blank"><h2>Ready to Run</h2><p>Select Run to see results</p></div>'
        : `<div class="blank"><h2>Choose What to Count or Measure</h2><div>${starts.map((v, i) => `<button type="button" class="btn" data-start="${i}" data-k="start:${i}">${E.valueLabel(v)}</button>`).join('')}</div></div>`;
    } else {
      R = E.rows(S.res, S.view, S.search, S.closed);
      const q = S.res.q; const last = q.rows.length ? field[q.rows[q.rows.length - 1]] : null;
      bar.hidden = false;
      const p = last ? 'Search ' + last.plural.toLowerCase() : '';
      const input = $('#rfind');
      input.parentElement.hidden = !last;
      input.placeholder = p; input.setAttribute('aria-label', p);
      if (input.value !== S.search) input.value = S.search;
      $('#rclear').hidden = !Object.keys(S.view.filters).length;
      body.classList.toggle('stale', stale());
      drawGrid();
    }
    $('#rfoot').innerHTML = `<button type="button" class="btn" data-export data-k="export" aria-haspopup="dialog" aria-disabled="${!!exportOff()}">Export As ${icon('caretDown')}</button><div class="totals${stale() ? ' muted' : ''}">${totals().map((t) => `<span>${esc(t)}</span>`).join('')}</div>`;
  }

  /* ---------- AG Grid ---------- */
  class Head {
    init(p) {
      const c = p.meta; const s = S.view.sort; const on = s.key === c.key; const f = !!S.view.filters[c.key]; const text = c.key === 'label';
      const el = (this.el = document.createElement('div'));
      el.className = 'head';
      const arrow = on ? `<span class="arrow"${s.dir === 'desc' ? ' style="transform:rotate(180deg)"' : ''}>${icon('sort')}</span>` : '';
      const funnel = `<button type="button" class="icon${f ? ' on' : ''}" tabindex="-1" data-funnel aria-label="Sort and filter ${esc(c.name)}">${icon('filter', 14)}</button>`;
      const name = `<button type="button" class="name" tabindex="-1" data-sort title="${esc(c.label)}">${esc(c.label)}</button>`;
      el.innerHTML = text ? `${name}<span class="space"></span>${arrow}${funnel}` : `${funnel}<span class="space"></span>${arrow}${name}`;
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-funnel]')) openColumn(c, p.eGridHeader);
        else if (e.target.closest('[data-sort]')) { sortBy(c); }
      });
      const cell = p.eGridHeader;
      cell.setAttribute('aria-sort', on ? (s.dir === 'desc' ? 'descending' : 'ascending') : 'none');
      cell.setAttribute('aria-haspopup', 'dialog');
      cell.classList.toggle('on', !text && (f || on));
    }
    getGui() { return this.el; }
    refresh() { return false; }
  }
  const theme = agGrid.themeQuartz.withParams({
    fontFamily: 'inherit', fontSize: 16, headerFontSize: 16, headerFontWeight: 700,
    foregroundColor: '#3b3a48', backgroundColor: '#ffffff', headerBackgroundColor: '#ededef', headerTextColor: '#3b3a48',
    accentColor: '#045070', borderColor: '#d4d4d7', oddRowBackgroundColor: '#ffffff', rowHoverColor: 'transparent',
    rowHeight: 32, headerHeight: 36, cellHorizontalPadding: 8, wrapperBorder: false, wrapperBorderRadius: 0, borderRadius: 0,
    headerColumnBorder: false, columnBorder: false, pinnedColumnBorder: false,
  });
  let shape = '';
  const pen = document.createElement('canvas').getContext('2d');
  const textWidth = (t) => { pen.font = "700 16px 'Public Sans', sans-serif"; return Math.ceil(pen.measureText(t).width); };
  function drawGrid() {
    const q = S.res.q; const body = $('#rbody');
    if (!$('#grid')) { body.innerHTML = '<div id="grid"></div><div class="blank" id="nomatch" hidden></div>'; grid = null; }
    const two = q.cols.length > 0 && q.values.length > 1;
    const now = JSON.stringify([q, S.view.sort, S.view.filters]);
    if (!grid) {
      grid = agGrid.createGrid($('#grid'), {
        theme, columnDefs: [], rowData: [], getRowId: (p) => p.data.id, suppressMovableColumns: true, animateRows: false,
        suppressCellFocus: false, ensureDomOrder: true, tooltipShowDelay: 200, tooltipShowMode: 'standard', groupHeaderHeight: 36, headerHeight: 36,
        defaultColDef: { sortable: false, resizable: true, suppressHeaderMenuButton: true, suppressHeaderContextMenu: true, tooltipComponent: Tip, suppressHeaderKeyboardEvent: (p) => p.event.key === 'Enter' || p.event.key === ' ' },
        rowClassRules: { 'is-group': (p) => p.data.group, 'is-total': (p) => p.data.isTotal },
        onCellClicked: (p) => { if (p.colDef.colId === 'label' && p.data.group) toggle(p.data); },
        onCellKeyDown: (p) => { if ((p.event.key === 'Enter' || p.event.key === ' ') && p.data.group) { p.event.preventDefault(); toggle(p.data); } },
      });
      shape = '';
    }
    if (shape !== now) {
      shape = now;
      const label = { key: 'label', label: q.rows.map((f) => field[f].label).join(', ') || 'All Records' };
      label.name = label.label;
      const def = (c) => ({
        colId: c.key, headerComponent: Head, headerComponentParams: { meta: c }, flex: 1, minWidth: Math.max(72, textWidth(c.label) + 36 + (S.view.sort.key === c.key ? 16 : 0)),
        cellClass: 'num' + (c.total ? ' total' : ''),
        valueGetter: (p) => p.data.vals[c.key],
        cellRenderer: (p) => { const v = p.data.vals[c.key]; return v == null ? `<span aria-hidden="true">–</span><span class="sr">${esc(E.emptyReason(S.res, c, v))}</span>` : E.format(S.res, c.m, v); },
        tooltipValueGetter: (p) => (p.data && p.data.vals && p.data.vals[c.key] == null ? E.emptyReason(S.res, c, p.data.vals[c.key]) : null),
      });
      const first = {
        colId: 'label', headerComponent: Head, headerComponentParams: { meta: label }, pinned: innerWidth > 720 ? 'left' : null,
        width: Math.max(q.rows.length > 1 ? 240 : 172, textWidth(label.label) + 64), cellClass: 'first', headerClass: 'first',
        valueGetter: (p) => p.data.label,
        cellRenderer: (p) => {
          const d = p.data; const pad = d.depth * 20;
          return d.group
            ? `<span class="rowlabel" style="padding-left:${pad}px"><button type="button" tabindex="-1" aria-expanded="${d.open}" aria-label="${esc(d.label)}">${icon('caretDown')}</button><span class="cut">${esc(d.label)}</span></span>`
            : `<span class="cut" style="padding-left:${d.isTotal ? 0 : pad}px">${esc(d.label)}</span>`;
        },
      };
      let defs = R.cols.map(def);
      if (two) {
        const by = new Map();
        R.cols.forEach((c, i) => (by.get(c.col) || by.set(c.col, { headerName: c.group, marryChildren: true, children: [] }).get(c.col)).children.push(defs[i]));
        defs = [...by.values()];
      }
      grid.setGridOption('columnDefs', [first, ...defs]);
      grid.refreshHeader();
      grid.setGridAriaProperty('label', S.name || 'Results');
    }
    grid.setGridOption('rowData', R.rows);
    grid.setGridOption('pinnedBottomRowData', q.rows.length && !R.rows.length ? [] : [R.total]);
    grid.refreshCells({ force: true });
    const none = $('#nomatch'); const empty = q.rows.length && !R.rows.length;
    none.hidden = !empty;
    if (empty) none.innerHTML = S.res.leaves.length ? '<h2>No Matches</h2><div><button type="button" class="btn" data-clear-all data-k="clear-all">Clear Search and Filters</button></div>' : '<h2>No Records Match the Filters</h2><p>Change or remove a filter, then run again</p>';
    fit();
  }
  class Tip { init(p) { this.el = document.createElement('div'); this.el.className = 'tip'; this.el.textContent = p.value; } getGui() { return this.el; } }
  function fit() {
    const el = $('#grid');
    if (!el || !grid || !R) return;
    const empty = S.res.q.rows.length && !R.rows.length;
    const need = 1 + $('.ag-header', el).offsetHeight + R.rows.length * 32 + (empty ? 0 : 33);
    const all = grid.getColumns() || [];
    const wide = all.reduce((s, c) => s + (c.getColDef().minWidth || c.getActualWidth()), 0) > el.clientWidth;
    el.style.height = Math.min($('#rbody').clientHeight, need + (wide ? 18 : 0)) + 'px';
    if (empty) $('#nomatch').style.height = `calc(100% - ${need}px)`;
  }
  function toggle(d) { S.closed.has(d.id) ? S.closed.delete(d.id) : S.closed.add(d.id); drawResults(); say(`${d.label} ${S.closed.has(d.id) ? 'closed' : 'open'}`); }

  function render() {
    if (!S || !$('#query')) return;
    const a = document.activeElement; const k = a && a.dataset ? a.dataset.k : null;
    const top = $('#query').scrollTop; const c = $('#canvas'); const ctop = c.scrollTop; const cleft = c.scrollLeft;
    syncTables(); drawTables(); drawQuery(); drawFoot(); drawResults();
    $('#query').scrollTop = top; c.scrollTop = ctop; c.scrollLeft = cleft;
    if (k && !document.contains(a)) focusKey(k);
  }

  /* ---------- Pages ---------- */
  const title = (t) => (document.title = `${t} | California Monitoring Program`);
  function queryPage() {
    const name = S.name || 'New Query';
    title(name);
    main.innerHTML = `<div><a class="crumb" href="#/queries">Saved Queries</a><h1>${esc(name)}</h1></div>
      <div class="workspace">
        <section class="panel tables" id="tables" aria-labelledby="fh"><div class="tables-bar"><h2 id="fh"><button type="button" data-shut data-k="shut" aria-controls="canvas">Tables${icon('caretDown', 18)}</button></h2><label class="search">${icon('search')}<input class="input" type="search" id="ffield" placeholder="Search fields" aria-label="Search fields"></label><div class="hint" id="fhint" aria-live="polite"></div><button type="button" class="btn" data-add-table data-k="add-table" aria-haspopup="menu">Add Table</button></div><div class="canvas" id="canvas"></div></section>
        <section class="panel build" aria-label="Query"><div class="query" id="query"></div><div class="toast" id="toast" role="group" aria-label="Message" hidden></div><div class="panel-foot" id="qfoot"></div></section>
        <section class="panel results" aria-label="Results"><div class="results-bar" id="rbar"><label class="search">${icon('search')}<input class="input" type="search" id="rfind"></label><button type="button" class="btn" id="rclear" data-k="rclear" hidden>Clear Filters</button></div><div class="results-body" id="rbody"></div><div class="panel-foot" id="rfoot"></div></section>
      </div>`;
    grid = null; shape = '';
    $('#ffield').addEventListener('input', () => {
      const box = $('#canvas'); drawTables();
      const m = $('mark', box);
      if (m) { const r = m.getBoundingClientRect(); const b = box.getBoundingClientRect(); if (r.left < b.left || r.right > b.right || r.top < b.top || r.bottom > b.bottom) box.scrollBy(r.left - b.left - b.width / 2, r.top - b.top - b.height / 2); }
    });
    $('#rfind').addEventListener('input', (e) => { S.search = e.target.value; drawResults(); clearTimeout(S.sayT); S.sayT = setTimeout(() => say(totals()[0] || ''), 600); });
    render();
  }
  function listPage() {
    title('Saved Queries');
    const names = (l) => l.join(', ') || '–';
    main.innerHTML = `<div class="titlebar"><h1>Saved Queries</h1><a class="btn fill" href="#/queries/new">New Query</a></div><div class="scroll" tabindex="0" role="region" aria-label="Saved Queries"><table class="table"><thead><tr><th scope="col">Name</th><th scope="col">Rows</th><th scope="col">Columns</th><th scope="col">Values</th><th scope="col">Last Run</th></tr></thead><tbody>${load().map((x) => `<tr><th scope="row"><a href="#/queries/${esc(x.id)}">${esc(x.name)}</a></th><td>${names(x.q.rows.map((f) => field[f].label))}</td><td>${names(x.q.cols.map((c) => field[c.f].label))}</td><td>${names(x.q.values.map(E.valueLabel))}</td><td>${x.lastRun || '–'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function dictionaryPage(f) {
    title('Data Dictionary');
    main.innerHTML = `<h1>Data Dictionary</h1><div class="dict">${GROUPS.map((g) => `<section aria-labelledby="d-${g}"><h2 id="d-${g}">${TABLES[g].label} (${TABLES[g].db})</h2><div class="scroll" tabindex="0" role="region" aria-labelledby="d-${g}"><table class="table"><thead><tr><th scope="col">Field</th><th scope="col">Database Name</th><th scope="col">Format</th><th scope="col">Units</th><th scope="col">Description</th></tr></thead><tbody>${FIELDS.filter((x) => x.table === g).map((x) => `<tr id="f-${x.id}"${x.id === f ? ' style="background:var(--tint)"' : ''}><th scope="row">${esc(x.label)}</th><td>${x.db}</td><td>${x.format}</td><td>${x.units || '–'}</td><td>${esc(x.desc)}${x.codes ? ' ' + Object.entries(x.codes).map(([a, b]) => `${a} = ${b}`).join('; ') : ''}</td></tr>`).join('')}</tbody></table></div></section>`).join('')}</div>`;
    const row = f && $('#f-' + f);
    if (row) row.scrollIntoView({ block: 'center' });
  }

  /* ---------- Demo Views: each one is also a link, #/demo/<id> ---------- */
  const runNow = () => { S.res = E.run(S.q); S.ran = clone(S.q); };
  const DEMOS = [
    { id: 'by-year', label: 'Count by Stream and Year', from: 0 },
    { id: 'nested', label: 'Nested Rows, Three Values', from: 1 },
    { id: 'nested-years', label: 'Nested Rows, Two Values by Year', from: 2 },
    { id: 'new', label: 'New Query' },
    { id: 'filtered', label: 'Sorted and Filtered Results', from: 0, set: () => (S.view = { sort: { key: '2024|0', dir: 'desc' }, filters: { '2024|0': { op: 'min', a: 20 } } }) },
    { id: 'not-run', label: 'Changes Not Run', from: 0, set: () => S.q.filters.push({ f: 'obs', in: ['C'] }) },
    { id: 'replaced', label: 'Column Replaced', from: 0, then: () => add('cols', 'obs') },
    { id: 'full', label: 'Rows Full', from: 1, set: () => { S.q.rows.push('method'); runNow(); }, then: () => refuse('rows', 'obs') },
    { id: 'tables', label: 'Join Between Tables', from: 0, then: () => openJoin('redd-header') },
    { id: 'added', label: 'Table Added', from: 0, then: () => addTable('count') },
  ];
  let after = null;
  const goTo = (hash) => (location.hash === hash ? route() : (location.hash = hash));
  /* Puts a stock query back the way it shipped. */
  function restore(id) {
    tablesOpen = true;
    delete drafts[id];
    const list = load(); const stock = SEEDS.find((x) => x.id === id); const i = list.findIndex((x) => x.id === id);
    if (stock && i >= 0) { list[i] = clone(stock); store(list); }
  }
  function resetView() {
    after = () => toastNow || toast('success', 'View reset.');
    if (S.demo) return goTo('#/demo/' + S.demo);
    restore(S.id);
    route();
  }
  function resetAll() {
    try { sessionStorage.removeItem(STORE); } catch (e) { /* storage is off */ }
    Object.keys(drafts).forEach((k) => delete drafts[k]);
    after = () => toast('success', 'Demo reset.');
    goTo('#/queries/' + SEEDS[0].id);
  }
  function openDemo() {
    const pick = (a, b) => DEMOS.slice(a, b).map((d) => ({ do: d.id, label: d.label }));
    openMenu('demo', 'Demo Views', '', [{ head: 'Queries' }, ...pick(0, 4), '-', { head: 'States' }, ...pick(4), '-', { do: 'reset-view', label: 'Reset This View', off: !S }, { do: 'reset-all', label: 'Reset Everything' }], (what) => finish(() => {
      if (what === 'reset-view') resetView(); else if (what === 'reset-all') resetAll(); else goTo('#/demo/' + what);
    }), 'end', { cls: 'demo' });
  }

  let first = true;
  function route() {
    let [, page, id] = location.hash.split('/');
    if (!page) return location.replace('#/queries/' + SEEDS[0].id);
    closePop();
    if (grid) { grid.destroy(); grid = null; }
    if (S && S.timer) { clearTimeout(S.timer); S.timer = 0; }
    pending = null; S = null; toastNow = null;
    const demo = page === 'demo' && DEMOS.find((d) => d.id === id);
    if (page === 'demo' && !demo) return location.replace('#/queries');
    if (demo) {
      tablesOpen = true;
      const stock = demo.from === undefined ? null : SEEDS[demo.from];
      page = 'queries'; id = stock ? stock.id : 'new';
      if (stock) restore(id);
      S = drafts[id] = newState(stock);
      S.demo = demo.id;
      if (demo.set) demo.set();
      history.replaceState(null, '', '#/queries/' + id);
    }
    if (page === 'dictionary') dictionaryPage(id);
    else if (demo) queryPage();
    else if (id === 'new') { S = drafts.new = newState(null); queryPage(); }
    else if (id) {
      const saved = load().find((x) => x.id === id);
      if (!saved) return location.replace('#/queries');
      S = drafts[id] || (drafts[id] = newState(saved));
      queryPage();
    } else listPage();
    $$('[data-nav]').forEach((a) => (a.dataset.nav === (page === 'dictionary' ? 'dictionary' : 'queries') ? a.setAttribute('aria-current', id && page === 'queries' ? 'true' : 'page') : a.removeAttribute('aria-current')));
    if (!first) { main.focus({ preventScroll: true }); if (page !== 'dictionary' || !id) scrollTo(0, 0); }
    first = false;
    if (demo && demo.then) demo.then();
    const done = after; after = null;
    if (done && S) done();
  }

  /* ---------- Events ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target;
    const hit = (s) => t.closest(s);
    let b;
    if (hit('[data-dead]')) return e.preventDefault();
    if (hit('#demo')) return openDemo();
    if (hit('.skip')) { e.preventDefault(); return main.focus(); }
    if (!main.contains(t) || !S) return;
    if (hit('[data-shut]')) { tablesOpen = !tablesOpen; return drawTables(); }
    if (hit('[data-add-table]')) return openAddTable();
    if ((b = hit('[data-hint]'))) return addTable(b.dataset.hint);
    if ((b = hit('[data-drop-table]'))) return removeTable(b.dataset.dropTable);
    if ((b = hit('[data-join]'))) return openJoin(b.dataset.join);
    if ((b = hit('[data-info]'))) return openDefinition(b.dataset.info);
    if ((b = hit('[data-plus]'))) return openFieldMenu(b.dataset.plus);
    if ((b = hit('[data-add]'))) return openPicker(b.dataset.add);
    if ((b = hit('[data-x]'))) { const c = b.closest('.chip'); return remove(c.dataset.box, +c.dataset.i); }
    if ((b = hit('.chip'))) { if (b.dataset.i !== 'new' && $('[data-chip]', b)) openChip(b.dataset.box, +b.dataset.i); return; }
    if (hit('[data-undo]')) return undo();
    if (hit('[data-toast-close]')) return closeToast();
    if (hit('[data-run]')) return run();
    if (hit('[data-stop]')) return stop();
    if (hit('[data-save]')) return save();
    if (hit('[data-export]')) return openExport();
    if ((b = hit('[data-start]'))) { const v = [count('redd'), count('visit'), { f: 'temp', agg: 'avg' }][+b.dataset.start]; change((q) => q.values.push(v), `${E.valueLabel(v)} added to Values`); return focusKey('run'); }
    if (hit('#rclear') || hit('[data-clear-all]')) { S.view.filters = {}; if (hit('[data-clear-all]')) S.search = ''; render(); $('#rfind').focus(); say(totals().join('. ')); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const cell = e.target.closest && e.target.matches('.ag-header-cell') ? e.target : null;
    if (!cell || !S || !R) return;
    e.preventDefault();
    const key = cell.getAttribute('col-id');
    const q = S.res.q;
    const l = q.rows.map((f) => field[f].label).join(', ') || 'All Records';
    openColumn(key === 'label' ? { key, label: l, name: l } : R.cols.find((c) => c.key === key), cell);
  });

  const dropAt = (box, y) => { const i = $$('.chip', box).findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }); return i < 0 ? $$('.chip', box).length : i; };
  const clearDrag = () => { $$('.drop.over').forEach((d) => d.classList.remove('over')); $$('.chip.before, .chip.after, .chip.leaving').forEach((c) => c.classList.remove('before', 'after', 'leaving')); };
  main.addEventListener('dragstart', (e) => {
    const c = e.target.closest('.chip'); const f = e.target.closest('.field');
    if (!c && !f) return;
    hideToast();
    if (c) { const x = S.q[c.dataset.box][+c.dataset.i]; if (!x) return; drag = { f: x.f || x, box: c.dataset.box, i: +c.dataset.i }; c.classList.add('dragging'); } else drag = { f: f.dataset.f };
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', field[drag.f].label);
  });
  const onOver = (e) => {
    const d = e.target.closest('[data-drop]');
    clearDrag();
    if (!drag) return;
    drag.full = null;
    if (!d) return;
    const box = d.dataset.drop;
    if (full(box) && drag.box !== box && !inBox(box, drag.f)) { drag.full = box; return; }
    e.preventDefault();
    d.classList.add('over');
    if (box === 'cols') { const c = $('.chip', d); if (c && S.q.cols[0].f !== drag.f) c.classList.add('leaving'); return; }
    const chips = $$('.chip', d); const at = dropAt(d, e.clientY);
    if (chips[at]) chips[at].classList.add('before'); else if (chips.length) chips[chips.length - 1].classList.add('after');
  };
  document.addEventListener('dragenter', onOver);
  document.addEventListener('dragover', onOver);
  main.addEventListener('drop', (e) => {
    const d = e.target.closest('[data-drop]');
    if (!d || !drag) return;
    e.preventDefault();
    const box = d.dataset.drop; let at = dropAt(d, e.clientY); const from = drag;
    drag = null; clearDrag();
    if (from.box === box) {
      if (at > from.i) at--;
      if (at !== from.i) move(box, from.i, at - from.i);
      return;
    }
    focusKey(add(box, from.f, at, from.box && from.box !== 'filters' ? from : undefined));
  });
  main.addEventListener('dragend', () => { if (drag && drag.full) refuse(drag.full, drag.f); drag = null; clearDrag(); $$('.dragging').forEach((c) => c.classList.remove('dragging')); });

  addEventListener('resize', () => { closePop(); drawLines(); fit(); });
  addEventListener('hashchange', route);
  document.fonts.load("700 16px 'Public Sans'").finally(route);
})();
