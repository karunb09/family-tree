// Loads family.json and shows it as a 3D tree (tree3d.js) or as a flat chart. Editing lives in edit.js and only loads when asked for.
const $ = id => document.getElementById(id);
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

window.Tree = {
  data: null,        // {title, first: {name, born, died, partner, children}}
  onPick: null,      // set while editing: called with (person, parent)
  draw,
  focus: p => { if (scene && view === '3d') return scene.lookAt(p, true); for (const b of document.querySelectorAll('main .couple')) if (b.person === p) { b.focus({preventScroll: true}); b.scrollIntoView({block: 'nearest'}); } },
};
let scene = null, view = 'chart';

function person(p, own) {
  const e = make('span', own ? 'p own' : 'p', p.name || 'No name');
  const years = p.died ? `${p.born || '?'}–${p.died}` : p.born ? `born ${p.born}` : '';
  if (years) e.append(' ', make('small', '', years));
  return e;
}
function couple(p, parent, tag) {
  const box = make(Tree.onPick || tag ? 'button' : 'div', tag ? '' : 'couple');
  box.append(person(p, true));
  if (p.partner) box.append(person(typeof p.partner === 'string' ? {name: p.partner} : p.partner));
  box.person = p;
  if (Tree.onPick || tag) { box.type = 'button'; box.addEventListener('click', () => Tree.onPick ? Tree.onPick(p, parent) : scene.lookAt(p, true)); }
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

function draw() {
  const {title, first} = Tree.data, kids = first && first.children || [];
  $('title').textContent = document.title = title || 'Family tree';
  $('first').replaceChildren(...first ? [couple(first, null)] : []);
  $('branches').style.setProperty('--n', kids.length || 1);
  $('branches').replaceChildren(...kids.map((k, i) => {
    const li = item(k, first); li.classList.add('branch'); li.style.setProperty('--c', `var(--t${i % 6 + 1})`); return li;
  }));
  if (view === '3d') scene.update(first, (p, parent) => couple(p, parent, true));
  const n = everyone(first).flatMap(names).length, g = first ? deep(first) : 0;
  $('count').textContent = n ? `${n} ${n === 1 ? 'person' : 'people'} across ${g} ${g === 1 ? 'generation' : 'generations'}` : 'No one here yet';
  threads(); find();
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
  document.body.classList.toggle('finding', !!q);
  for (const p of document.querySelectorAll('main .p')) { const hit = !!q && p.firstChild.data.toLowerCase().includes(q); p.classList.toggle('hit', hit); n += hit; if (hit) hits.add(p.parentNode.person); }
  if (scene) scene.find(q ? hits : null);
  $('found').textContent = !q ? '' : n === 0 ? 'No one by that name' : n === 1 ? '1 person' : `${n} people`;
}
$('find').addEventListener('input', find);
$('search').addEventListener('submit', e => {
  e.preventDefault(); const h = document.querySelector('main .hit'); if (h && view === '3d') return Tree.focus(h.parentNode.person); if (h) { $('find').blur(); h.scrollIntoView({block: 'center'}); }
});

async function setView(v) {
  if (v === '3d' && !scene) try { scene = (await import('./tree3d.js')).mount($('scene')); } catch (e) { console.warn(e); }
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
  try { (await import('./edit.js')).start(); }
  catch { $('count').textContent = "The editor didn't load. Check your connection and try again."; }
  $('edit').disabled = false;
});

fetch('family.json', {cache: 'no-cache'})
  .then(r => { if (!r.ok) throw new Error(`family.json could not be loaded (${r.status}).`); return r.json(); })
  .then(async d => { Tree.data = d; let v = '3d'; try { v = localStorage.getItem('family-tree-view') || v; } catch {} await setView(v); })
  .catch(e => { $('title').textContent = "The family tree didn't load"; $('count').textContent = e instanceof SyntaxError ? 'There is a typo in family.json: ' + e.message : 'Check your connection and reload the page.'; });
