// Loads family.json and shows it as a 3D tree (tree3d.js) or as a flat chart. Editing lives in edit.js and only loads when asked for.
const VER = new URL(document.currentScript.src).search;      // the ?v= in index.html: change it there whenever a .js file changes, so nobody runs a mix of old and new
const $ = id => document.getElementById(id);
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

window.Tree = {
  data: null,        // {title, first: {name, born, died, partner, children}}
  onPick: null,      // set while editing: called with (person, parent)
  draw,
  focus: p => { if (scene && view === '3d') return scene.lookAt(p, true); for (const b of document.querySelectorAll('main .couple')) if (b.person === p) { b.focus({preventScroll: true}); b.scrollIntoView({block: 'nearest'}); } },
};
let scene = null, view = 'chart', branch = null, drawn = null;      // branch: the person whose family is open, or null for everyone

// A date of birth can be partial: "1947", "1947-03", "1947-03-14", or "--03-14" when the year is not known.
function birth(v) {
  const m = /^(\d{4}|-)(?:-(\d\d))?(?:-(\d\d))?$/.exec(String(v || '')); if (!m) return String(v || '');
  const [, y, mo, d] = m, year = y !== '-'; if (!mo) return year ? y : '';
  return new Date(Date.UTC(year ? +y : 2000, mo - 1, d || 1)).toLocaleDateString(undefined, {timeZone: 'UTC', month: 'short', ...d && {day: 'numeric'}, ...year && {year: 'numeric'}});
}
function person(p, own) {
  const e = make('span', own ? 'p own' : 'p', p.name || 'No name');
  const b = p.died && !branch ? (/^\d{4}/.exec(p.born || '') || [''])[0] : birth(p.born), years = p.died ? `${b || '?'}${/ /.test(b) ? ' – ' : '–'}${p.died}` : b && branch ? `born ${b}` : '';      // birth dates show only inside an opened branch, not on the whole tree
  if (years) { const s = make('small', '', years.replace(/^born /, '')); if (years.startsWith('born ')) s.prepend(make('i', '', 'born ')); e.append(' ', s); }
  return e;
}
function couple(p, parent, tag) {
  const box = make('button', tag ? '' : 'couple');
  box.append(person(p, true));
  if (p.partner) box.append(person(typeof p.partner === 'string' ? {name: p.partner} : p.partner));
  if (branch && p.partner && p.married) box.append(make('span', 'wed', `Married ${birth(p.married)}`));      // like birth dates, only inside an opened branch
  box.person = p;
  box.type = 'button'; box.addEventListener('click', () => Tree.onPick ? Tree.onPick(p, parent) : open(p));
  return box;
}
function item(p, parent) {
  const li = make('li'), kids = p.children || [];
  li.append(couple(p, parent));
  if (kids.length) { li.classList.add('has'); const ul = make('ul'); ul.append(...kids.map(k => item(k, p))); li.append(ul); }
  return li;
}
const deep = p => 1 + Math.max(0, ...(p.children || []).map(deep));
const everyone = p => p ? [p, ...(p.children || []).flatMap(everyone)] : [];
const names = p => [p.name, p.partner && (p.partner.name || p.partner)].filter(Boolean);

// ---------- opening one branch: only that person and the family below them ----------
const lineTo = (p, from = Tree.data.first) => { if (!from) return []; if (from === p) return [from]; for (const c of from.children || []) { const l = lineTo(p, c); if (l.length) return [from, ...l]; } return []; };
const steps = p => { const l = p ? lineTo(p) : []; return l.slice(1).map((c, i) => l[i].children.indexOf(c)); };
function open(p, keep) {                       // someone without children opens their parents' branch and is pointed out there
  const line = lineTo(p), alone = !(p.children || []).length, to = alone ? line.at(-2) || p : p, next = to === Tree.data.first ? null : to;
  if (next !== branch) { branch = next; if (!keep) history.pushState({steps: steps(branch)}, ''); draw(); if (view !== '3d') scrollTo(0, 0); }
  if (alone || to === Tree.data.first) Tree.focus(p);
}
addEventListener('popstate', e => {              // the browser's Back button closes the branch again
  if (!Tree.data || Tree.onPick) return; let p = Tree.data.first; const s = e.state && e.state.steps || [];
  for (const i of s) p = p && (p.children || [])[i]; branch = s.length && p ? p : null; draw();
});
function trail() {
  const line = branch ? lineTo(branch) : []; $('path').hidden = !branch; if (!branch) return $('path').replaceChildren();
  const step = (label, p) => { const b = make('button', '', label); b.type = 'button'; b.addEventListener('click', () => open(p)); return b; };
  $('path').replaceChildren(step('Show everyone', line[0]), ...line.slice(1).flatMap(p => [make('span', '', '/'), p === branch ? make('strong', '', p.name) : step(p.name, p)]));
}

function draw() {
  if (Tree.onPick || branch && !lineTo(branch).length) branch = null;                  // editing always shows everyone
  document.body.classList.toggle('editing', !!Tree.onPick);
  const {title} = Tree.data, first = branch || Tree.data.first, kids = first && first.children || [];
  $('title').textContent = document.title = title || 'Family tree';
  $('first').replaceChildren(...first ? [couple(first, null)] : []);
  $('branches').style.setProperty('--n', kids.length || 1);
  $('branches').replaceChildren(...kids.map((k, i) => {
    const li = item(k, first); li.classList.add('branch'); li.style.setProperty('--c', `var(--t${i % 6 + 1})`); return li;
  }));
  if (view === '3d') scene.update(first, (p, parent) => couple(p, parent, true), drawn && drawn !== first && !Tree.onPick, !branch); drawn = first;
  const n = everyone(first).flatMap(names).length, g = first ? deep(first) : 0;
  trail();
  $('count').textContent = n ? `${n} ${n === 1 ? 'person' : 'people'} ${branch ? 'in this branch, ' : ''}across ${g} ${g === 1 ? 'generation' : 'generations'}` : 'No one here yet';
  threads(); find(); today();
}

// One coloured thread runs from the first couple to each of their children.
function threads() {
  const lis = [...$('branches').children], n = lis.length, wide = document.documentElement.clientWidth;
  const stack = wide < Math.max(760, n * 180 + 60);
  document.body.classList.toggle('stack', stack);
  if (!n) { $('threads').replaceChildren(); return; }
  const box = document.querySelector('main').getBoundingClientRect(), top = $('first').firstChild.getBoundingClientRect();
  $('threads').innerHTML = lis.map((li, i) => {
    const h = li.getBoundingClientRect(), x = h.left - box.left + 8.5, y = h.top - box.top + 12.5, y0 = top.bottom - box.top - 1, r = 9;
    const x0 = top.left - box.left + 8.5 + 9 * (stack ? n - 1 - i : i), turn = y0 + 20 + 9 * (n - 1 - i);
    const d = stack ? `M${x0} ${y0}V${y - r}q0 ${r} ${r} ${r}H${x - 8}`
      : x - x0 < 1 ? `M${x0} ${y0}V${y - 8}`
      : `M${x0} ${y0}V${turn - r}q0 ${r} ${r} ${r}H${x - r}q${r} 0 ${r} ${r}V${y - 8}`;
    return `<path d="${d}" style="stroke:var(--t${i % 6 + 1})"/>`;
  }).join('');
}
new ResizeObserver(() => Tree.data && threads()).observe(document.querySelector('main'));

function find() {
  const q = $('find').value.trim().toLowerCase(), hits = new Set(); let n = 0;
  if (q && branch) { branch = null; return draw(); }                     // searching looks through everyone
  document.body.classList.toggle('finding', !!q);
  for (const p of document.querySelectorAll('main .p')) { const hit = !!q && p.firstChild.data.toLowerCase().includes(q); p.classList.toggle('hit', hit); n += hit; if (hit) hits.add(p.parentNode.person); }
  if (scene) scene.find(q ? hits : null);
  $('found').textContent = !q ? '' : n === 0 ? 'No one by that name' : n === 1 ? '1 person' : `${n} people`;
}
// ---------- the Today panel: birthdays and wedding anniversaries ----------
function occasions() {
  const now = new Date(), day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()), list = [];
  const note = (kind, who, p, date, gone) => {
    const m = /^(\d{4}|-)-(\d\d)-(\d\d)$/.exec(String(date || '')); if (!m) return;
    const on = y => { const leap = new Date(y, 1, 29).getMonth() === 1; return new Date(y, m[2] - 1, m[2] === '02' && m[3] === '29' && !leap ? 28 : +m[3]); };
    let when = on(day0.getFullYear()); if (when < day0) when = on(day0.getFullYear() + 1);
    list.push({kind, who, p, gone, when, away: Math.round((when - day0) / 864e5), from: m[1] === '-' ? 0 : +m[1], years: m[1] === '-' ? 0 : when.getFullYear() - m[1]});
  };
  for (const p of everyone(Tree.data.first)) {
    const q = typeof p.partner === 'string' ? {name: p.partner} : p.partner;
    note('birthday', p.name, p, p.born, p.died); if (!q) continue;
    note('birthday', q.name, p, q.born, q.died); note('anniversary', `${p.name} and ${q.name}`, p, p.married, p.died || q.died);
  }
  return list.sort((a, b) => a.away - b.away);
}
function today() {
  const all = occasions(), now = all.filter(o => !o.away), glad = now.filter(o => !o.gone), next = all.filter(o => o.away && !o.gone).slice(0, 5), out = [];
  $('daybtn').textContent = glad.length ? `Today (${glad.length})` : 'Today'; $('daybtn').classList.toggle('main', glad.length > 0);
  const line = o => o.kind === 'birthday' ? o.years ? `${o.who} turns ${o.years} today` : `It's ${o.who}'s birthday today` : o.years ? `${o.who} have been married ${o.years} ${o.years === 1 ? 'year' : 'years'} today` : `It's ${o.who}'s anniversary today`;
  $('daynote').hidden = !glad.length || !!branch; $('daynote').textContent = glad.length ? line(glad[0]) + (glad.length > 1 ? `, and ${glad.length - 1} more` : '') : '';
  const rows = (title, list, say) => {
    if (!list.length) return; const ul = make('ul');
    ul.append(...list.map(o => { const b = make('button', '', ''), li = make('li'); b.type = 'button'; b.append(make('strong', '', o.who), make('span', '', say(o)));
      b.addEventListener('click', () => { if (innerWidth <= 900) side(false); $('find').value = ''; Tree.onPick ? Tree.focus(o.p) : open(o.p); }); li.append(b); return li; }));
    out.push(make('h3', '', title), ul);
  };
  const date = o => o.when.toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}), soon = o => o.away === 1 ? 'Tomorrow' : date(o);
  rows('Birthdays', glad.filter(o => o.kind === 'birthday'), o => o.years ? `Turns ${o.years} today` : 'Birthday today');
  rows('Anniversaries', glad.filter(o => o.kind === 'anniversary'), o => o.years ? `Married ${o.years} ${o.years === 1 ? 'year' : 'years'} today` : o.from ? 'Married today' : 'Anniversary today');
  rows('Remembering', now.filter(o => o.gone), o => (o.kind === 'birthday' ? 'Born' : 'Married') + (o.from ? ` on this day in ${o.from}` : ' on this day'));
  if (!now.length) out.push(make('p', '', all.length ? 'No birthdays or anniversaries today.' : 'No birthdays or anniversaries have been added yet. Choose Edit, pick a couple, and add their dates.'));
  rows('Coming up', next, o => `${soon(o)}, ${o.kind === 'birthday' ? o.years ? `turns ${o.years}` : 'birthday' : o.years ? `married ${o.years} ${o.years === 1 ? 'year' : 'years'}` : 'anniversary'}`);
  $('daydate').textContent = new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'}); $('daylist').replaceChildren(...out);
}
function side(open) {
  $('day').hidden = !open; document.body.classList.toggle('side', open); $('daybtn').setAttribute('aria-expanded', open);
  history.replaceState(history.state, '', open ? '#today' : location.pathname); (open ? $('dayclose') : $('daybtn')).focus({preventScroll: true});
}
$('daybtn').addEventListener('click', () => side($('day').hidden));
$('daynote').addEventListener('click', () => side(true));
$('dayclose').addEventListener('click', () => side(false));
$('day').addEventListener('keydown', e => { if (e.key === 'Escape') side(false); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && Tree.data) today(); });     // a page left open overnight catches up

$('find').addEventListener('input', find);
$('search').addEventListener('submit', e => {
  e.preventDefault(); const h = document.querySelector('main .hit'); if (h && view === '3d') return Tree.focus(h.parentNode.person); if (h) { $('find').blur(); h.scrollIntoView({block: 'center'}); }
});

async function setView(v) {
  if (v === '3d' && !scene) try { scene = (await import('./tree3d.js' + VER)).mount($('scene')); } catch (e) { console.warn(e); }
  view = v === '3d' && scene ? '3d' : 'chart';
  document.body.classList.toggle('three', view === '3d'); $('scene').hidden = view !== '3d';
  $('v3d').setAttribute('aria-pressed', view === '3d'); $('vchart').setAttribute('aria-pressed', view !== '3d');
  if (v === '3d' && !scene) { $('v3d').disabled = true; $('v3d').title = "This browser can't show 3D"; }
  if (Tree.data) draw();
}
for (const [id, v] of [['v3d', '3d'], ['vchart', 'chart']]) $(id).addEventListener('click', () => { setView(v); try { localStorage.setItem('family-tree-view', v); } catch {} });
$('scene').addEventListener('pointerdown', () => $('hint').classList.add('off'));

$('edit').addEventListener('click', async () => {
  $('edit').disabled = true;
  try { (await import('./edit.js' + VER)).start(); }
  catch { $('count').textContent = "The editor didn't load. Check your connection and try again."; }
  $('edit').disabled = false;
});

fetch('family.json', {cache: 'no-cache'})
  .then(r => { if (!r.ok) throw new Error(`family.json could not be loaded (${r.status}).`); return r.json(); })
  .then(async d => { Tree.data = d; let v = '3d'; try { v = localStorage.getItem('family-tree-view') || v; } catch {} await setView(v); if (location.hash === '#today') side(true); })
  .catch(e => { $('title').textContent = "The family tree didn't load"; $('count').textContent = e instanceof SyntaxError ? 'There is a typo in family.json: ' + e.message : 'Check your connection and reload the page.'; });
