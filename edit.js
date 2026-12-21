// Editing: add, change, move and delete people, then publish family.json back to GitHub.
const REPO = 'karunb09/family-tree', BRANCH = 'main', FILE = `https://api.github.com/repos/${REPO}/contents/family.json`;
const KEY = 'family-tree-key', DRAFT = 'family-tree-draft';
const NEW_KEY = 'https://github.com/settings/personal-access-tokens/new?name=Family+tree&description=Publish+changes+to+the+family+tree&expires_in=366&contents=write';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = (box, k, v) => { try { if (v === undefined) return box.getItem(k); v === null ? box.removeItem(k) : box.setItem(k, v); } catch {} return null; };
const clone = x => JSON.parse(JSON.stringify(x));
const size = p => 1 + (p.partner ? 1 : 0) + (p.children || []).reduce((n, c) => n + size(c), 0);

let key = '', sha = '', published = '', undo = [], bar, say, bUndo, bPublish, bForget, bFirst;

// ---------- the file ----------
function tidy(p) {                              // keep the file short: leave out anything empty
  const o = {name: p.name};
  for (const k of ['born', 'died']) if (p[k]) o[k] = p[k];
  if (p.partner) { const q = tidy(p.partner); o.partner = Object.keys(q).length > 1 ? q : q.name; if (p.married) o.married = p.married; }
  if (p.children && p.children.length) o.children = p.children.map(tidy);
  return o;
}
function lines(p, pad) {                        // one person per line, so changes are easy to follow on GitHub
  const {children, ...own} = p, head = Object.entries(own).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ');
  return children ? `${pad}{${head}, "children": [\n${children.map(c => lines(c, pad + '  ')).join(',\n')}\n${pad}]}` : `${pad}{${head}}`;
}
const text = d => `{\n"title": ${JSON.stringify(d.title || 'Family tree')},\n"first":\n${d.first ? lines(tidy(d.first), '') : 'null'}\n}\n`;
function open(p) {                              // partners become full people while editing
  if (!p) return p;
  if (typeof p.partner === 'string') p.partner = {name: p.partner};
  p.children = (p.children || []).map(open); return p;
}
const toB64 = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const api = (url, opt = {}) => fetch(url, {cache: 'no-store', ...opt, headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, ...opt.headers}});

// ---------- starting and stopping ----------
export async function start() {
  key = key || store(sessionStorage, KEY) || store(localStorage, KEY) || '';
  if (!key) return askKey();
  const problem = await load(); if (problem) return askKey(problem);
  begin();
}
async function load() {
  try {
    const who = await api(`https://api.github.com/repos/${REPO}`);
    if (who.status === 401) return 'GitHub did not accept that key. It may be mistyped or expired.';
    if (!who.ok) return `GitHub answered with an error (${who.status}). Try again in a minute.`;
    if (!((await who.json()).permissions || {}).push) return 'That key belongs to an account that cannot change this tree.';
    const r = await api(`${FILE}?ref=${BRANCH}`); if (!r.ok) return `The family list could not be read (${r.status}).`;
    const f = await r.json(); sha = f.sha; published = fromB64(f.content);
  } catch { return "Couldn't reach GitHub. Check your connection and try again."; }
  return '';
}
function begin() {
  let d = JSON.parse(published);
  try {
    const draft = JSON.parse(store(localStorage, DRAFT));
    if (draft && draft.text !== published && confirm(draft.sha === sha ? 'You have changes from an earlier visit that were never published. Keep working on them?'
      : 'You have unpublished changes from an earlier visit, but the tree has changed since then. Use your older copy anyway? Publishing it replaces the newer tree.')) d = JSON.parse(draft.text);
  } catch {}
  open(d.first); Tree.data = d; Tree.onPick = panel; undo = [];
  if (!bar) {
    say = el('span', {id: 'say', role: 'status'});
    bUndo = el('button', {className: 'btn', textContent: 'Undo', onclick: back});
    bPublish = el('button', {className: 'btn main', textContent: 'Publish', onclick: publish});
    bForget = el('button', {className: 'link', textContent: 'Forget my key', onclick: () => { store(localStorage, KEY, null); store(sessionStorage, KEY, null); say.textContent = 'Key removed from this device. It works until you stop editing.'; bForget.hidden = true; }});
    bFirst = el('button', {className: 'btn main', textContent: 'Add the first person', onclick: () => panel({name: '', children: []}, null, 'first')});
    bar = el('div', {id: 'bar'}, say, bFirst, bUndo, bPublish, el('button', {className: 'btn', textContent: 'Stop editing', onclick: stop}), bForget);
    document.body.append(bar);
  }
  bForget.hidden = !(store(localStorage, KEY) || store(sessionStorage, KEY));
  bar.hidden = false; document.getElementById('edit').hidden = true; show('Pick anyone to change them or add to their branch.');
}
function stop() {
  if (dirty() && !confirm('Stop editing? Your unpublished changes stay in this browser and you can pick them up later.')) return;
  Tree.onPick = null; Tree.data = JSON.parse(published); Tree.draw();
  if (!store(localStorage, KEY) && !store(sessionStorage, KEY)) key = '';
  bar.hidden = true; document.getElementById('edit').hidden = false;
}
const saved = () => { const d = JSON.parse(published); open(d.first); return d; };
const dirty = () => text(Tree.data) !== text(saved());
function show(message, focus) {
  Tree.draw(); const d = dirty();
  bFirst.hidden = !!Tree.data.first;
  bUndo.disabled = !undo.length; bPublish.disabled = !d; say.textContent = message;
  store(localStorage, DRAFT, d ? JSON.stringify({sha, text: text(Tree.data)}) : null);
  if (focus) Tree.focus(focus);
}
const remember = () => { undo.push(clone(Tree.data)); if (undo.length > 100) undo.shift(); };
function back() { if (undo.length) { Tree.data = undo.pop(); show('Undone.'); } }

// ---------- dialogs ----------
function dialog(build) {
  const d = el('dialog'), f = el('form', {noValidate: true}); d.append(f); build(f, d); document.body.append(d);
  d.setAttribute('aria-label', f.querySelector('h2').textContent);
  d.addEventListener('close', () => d.remove()); d.showModal(); return d;
}
function field(label, props, cls) { const i = el('input', {autocomplete: 'off', ...props}); return [el('label', {className: cls || ''}, label, i), i]; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function pickDate(v, label, what) {             // month, day and year; any part can be left out
  const [, y = '', m = '', d = ''] = /^(\d{4}|-)(?:-(\d\d))?(?:-(\d\d))?$/.exec(String(v || '')) || [], num = {inputMode: 'numeric', autocomplete: 'off'};
  const mo = el('select', {ariaLabel: `Month of ${what}`}, el('option', {value: '', textContent: 'Month'}), ...MONTHS.map((t, i) => el('option', {value: String(i + 1).padStart(2, '0'), textContent: t}))); mo.value = m;
  const day = el('input', {...num, ariaLabel: `Day of ${what}`, placeholder: 'Day', maxLength: 2, value: d && String(+d)}), yr = el('input', {...num, ariaLabel: `Year of ${what}`, placeholder: 'Year', maxLength: 4, value: y === '-' ? '' : y});
  return {
    box: el('div', {role: 'group', ariaLabel: label}, el('span', {textContent: label}), el('div', {className: 'dob'}, mo, day, yr)), empty: () => !mo.value && !day.value.trim() && !yr.value.trim(),
    read() {                                     // {value}, or {bad: what to fix}
      const Y = yr.value.trim(), M = mo.value, D = day.value.trim();
      if (Y && !/^\d{4}$/.test(Y)) return {bad: 'Enter years as four digits, such as 1950.'};
      if (D && !M) return {bad: `Choose the month of ${what}, or clear the day.`};
      if (M && !D && !Y) return {bad: `Add the day or the year of ${what}.`};
      const real = new Date(Date.UTC(+Y || 2000, (+M || 1) - 1, +D || 1));
      if (D && (!/^\d{1,2}$/.test(D) || real.getUTCDate() !== +D)) return {bad: `${MONTHS[M - 1]}${Y ? ' ' + Y : ''} has no day ${D}.`};
      if (Y && real > new Date()) return {bad: `The date of ${what} is in the future.`};
      return {value: !M ? (Y ? +Y : undefined) : [Y || '-', M, D && D.padStart(2, '0')].filter(Boolean).join('-')};
    },
  };
}
function dates(p) {                             // date of birth and year of death
  const dob = pickDate(p.born, 'Date of birth', 'birth'), [died, end] = field('Year of death', {inputMode: 'numeric', maxLength: 4, value: p.died || ''});
  return {
    box: el('div', {className: 'wide when'}, dob.box, died), empty: () => dob.empty() && !end.value.trim(),
    read() {
      const b = dob.read(), E = end.value.trim(), y = /^\d{4}/.exec(String(b.value || '')); if (b.bad) return b;
      if (E && !/^\d{4}$/.test(E)) return {bad: 'Enter years as four digits, such as 1950.'};
      if (E && y && +E < +y[0]) return {bad: 'The year of death is before the year of birth.'};
      return {born: b.value, died: E ? +E : undefined};
    },
  };
}

function panel(p, parent, adding) {             // adding: 'first', 'child' or 'parent' when p is new
  const isFirst = p === Tree.data.first || adding === 'first' || adding === 'parent', q = p.partner || {}, list = parent ? parent.children : null;
  dialog((f, d) => {
    const [n, name] = field('Name', {value: p.name || ''}, 'wide'), life = dates(p);
    const [n2, name2] = field('Name', {value: q.name || ''}, 'wide'), life2 = dates(q), wed = pickDate(p.married, 'Wedding date', 'wedding'); wed.box.className = 'wide';
    const [t, title] = field('Title of the tree', {value: Tree.data.title || ''}, 'wide'), oops = el('p', {className: 'oops', role: 'alert', hidden: true});
    const heading = adding === 'child' ? `Add a child of ${parent.name}` : adding === 'parent' ? `Add a parent of ${Tree.data.first.name}` : adding ? 'Add the first person' : p.name;
    f.append(el('h2', {textContent: heading}), el('fieldset', {}, n, life.box), el('fieldset', {}, el('legend', {textContent: 'Partner'}), n2, life2.box, wed.box),
      el('p', {className: 'note', textContent: 'Everyone who opens the website can see these dates. A day and month are enough for the birthday and anniversary reminders.'}));
    if (isFirst) f.append(el('fieldset', {}, t));
    f.append(oops);
    const act = (label, fn, props = {}) => el('button', {type: 'button', className: 'btn', textContent: label, onclick: fn, ...props});
    f.append(el('div', {className: 'row'}, el('button', {className: 'btn main', textContent: adding ? 'Add' : 'Save'}), act('Cancel', () => d.close())));

    const put = () => {                          // read the form into the tree; false if something needs fixing
      const bad = m => { oops.textContent = m; oops.hidden = false; return false; };
      const a = life.read(), b = life2.read(), w = wed.read();
      if (!name.value.trim()) { name.focus(); return bad('Enter a name.'); }
      if (a.bad || b.bad) return bad(a.bad || `Partner: ${b.bad}`);
      if (w.bad) return bad(w.bad);
      if (!name2.value.trim() && !(life2.empty() && wed.empty())) { name2.focus(); return bad("Enter the partner's name, or clear their dates."); }
      const next = {name: name.value.trim(), ...a, partner: name2.value.trim() ? {name: name2.value.trim(), ...b} : undefined, married: w.value};
      const changed = adding || JSON.stringify(tidy({...p, children: null})) !== JSON.stringify(tidy(next)) || isFirst && title.value.trim() !== (Tree.data.title || '');
      if (!changed) return 'same';
      remember(); Object.assign(p, next); p.children = p.children || [];
      if (isFirst) Tree.data.title = title.value.trim() || 'Family tree';
      if (adding === 'child') parent.children.push(p);
      if (adding === 'first') Tree.data.first = p;
      if (adding === 'parent') { p.children = [Tree.data.first]; Tree.data.first = p; }
      return true;
    };
    f.addEventListener('submit', e => { e.preventDefault(); const r = put(); if (!r) return; d.close(); show(r === 'same' ? 'Nothing changed.' : adding ? `Added ${p.name}.` : `Saved ${p.name}.`, p); });
    if (adding) return;

    const then = fn => () => { if (!put()) return; d.close(); show('', p); fn(); };   // keep what was typed before moving on
    const move = by => () => { if (!put()) return; const i = list.indexOf(p); remember(); list.splice(i, 1); list.splice(i + by, 0, p); d.close(); show(`Moved ${p.name}.`, p); };
    const more = el('div', {className: 'row'}, act('Add a child', then(() => panel({name: '', children: []}, p, 'child'))));
    if (isFirst) more.append(act('Add a parent above', then(() => panel({name: ''}, null, 'parent'))));
    if (list && list.length > 1) { const i = list.indexOf(p); more.append(act('Move earlier', move(-1), {disabled: i === 0}), act('Move later', move(1), {disabled: i === list.length - 1})); }
    f.append(more);
    const gone = size(p), kids = p.children.length;
    f.append(el('div', {className: 'row'}, act(!list ? `Delete the whole tree (${gone} people)` : kids ? `Delete this whole branch (${gone} people)` : p.partner ? 'Delete this couple' : 'Delete this person', () => {
      if (!list && !confirm(`Delete all ${gone} people? Nothing changes on the website until you publish.`)) return;
      remember(); if (list) list.splice(list.indexOf(p), 1); else Tree.data.first = null;
      d.close(); show(`Deleted ${p.name}${gone > 1 ? ` and ${gone - 1} more` : ''}. Undo brings them back.`, parent);
    }, {className: 'btn bad'})));
  });
}

function askKey(problem = '') {
  dialog((f, d) => {
    const [k, box] = field('GitHub key', {type: 'password', spellcheck: false}, 'wide'), keep = el('input', {type: 'checkbox', checked: false}), oops = el('p', {className: 'oops', role: 'alert', textContent: problem, hidden: !problem});
    const go = el('button', {className: 'btn main', textContent: 'Start editing'});
    const link = el('a', {href: NEW_KEY, target: '_blank', rel: 'noopener', textContent: 'Create one on GitHub'});
    f.append(el('h2', {textContent: 'Edit the tree'}), el('p', {}, 'Only the owner can publish changes. Paste your GitHub key for this site. No key yet? ', link, `, choose “Only select repositories” and pick ${REPO.split('/')[1]}.`),
      el('fieldset', {}, k), oops, el('label', {className: 'tick'}, keep, 'Remember the key on this device'),
      el('div', {className: 'row'}, go, el('button', {type: 'button', className: 'btn', textContent: 'Cancel', onclick: () => d.close()})));
    if (problem) { key = ''; store(sessionStorage, KEY, null); store(localStorage, KEY, null); }
    f.addEventListener('submit', async e => {
      e.preventDefault(); key = box.value.trim(); if (!key) { oops.textContent = 'Paste the key first.'; oops.hidden = false; return; }
      go.disabled = true; go.textContent = 'Checking…'; const p = await load(); go.disabled = false; go.textContent = 'Start editing';
      if (p) { key = ''; oops.textContent = p; oops.hidden = false; return; }
      store(keep.checked ? localStorage : sessionStorage, KEY, key); d.close(); begin();
    });
  });
}

// ---------- publishing ----------
async function publish() {
  const next = text(Tree.data), was = saved().first, now = Tree.data.first, a = was ? size(was) : 0, b = now ? size(now) : 0;
  if (a - b >= 5 && !confirm(`This takes the tree from ${a} people to ${b}. Publish it?`)) return;
  bPublish.disabled = true; bPublish.textContent = 'Publishing…';
  let message;
  try {
    const r = await api(FILE, {method: 'PUT', body: JSON.stringify({message: `Update the family tree (${b} people)`, content: toB64(next), sha, branch: BRANCH})});
    if (r.ok) { sha = (await r.json()).content.sha; published = next; message = 'Published. The website shows it in a minute or two.'; }
    else if (r.status === 409 || r.status === 422) message = 'Not published: the tree was changed somewhere else after you started. Reload the page and choose Edit to continue.';
    else if (r.status === 401) message = 'Not published: your key has expired. Reload the page and enter a new one.';
    else if (r.status === 403 || r.status === 404) message = 'Not published: your key can only read. Create one with Contents set to “Read and write”.';
    else message = `Not published: GitHub answered with an error (${r.status}). Try again in a minute.`;
  } catch { message = "Not published: couldn't reach GitHub. Your changes are safe in this browser."; }
  bPublish.textContent = 'Publish'; show(message);
}
