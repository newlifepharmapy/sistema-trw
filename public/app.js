(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOJAS = { PY: { nome: 'Paraguay', cur: 'USD' }, SP: { nome: 'São Paulo', cur: 'BRL' } };
const PAYS = ['PIX / Transf.', 'USDT', 'EFETIVO'];
const TITLES = { dash: 'Dashboard', PY: 'Vendas Paraguay', SP: 'Vendas São Paulo', orc: 'Orçamentos', hist: 'Histórico de vendas', cli: 'Clientes', forn: 'Negócios / Fornecedores', tab: 'Tabela WhatsApp', stock: 'Estoque total', stPY: 'Estoque Paraguay', stSP: 'Estoque São Paulo', prod: 'Produtos', buy: 'Compras e entradas', imp: 'Importações', fx: 'Câmbio', users: 'Usuários', nota: 'Impressão da nota', bot: 'Bot WhatsApp', bped: 'Pedidos WhatsApp', shop: 'Loja online' };
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

const S = { v: null, rate: null, settings: null, historico: [], users: [], products: [], sales: [], purchases: [], imports: [], transfers: [], trfItems: [], quotes: [], orcItems: [], me: null, tab: null,
  period: ls.get('trw_period') || '30', disp: ls.get('trw_disp') || 'USD',
  carts: { PY: { items: [], cur: 'USD', pay: 'EFETIVO' }, SP: { items: [], cur: 'BRL', pay: 'PIX / Transf.' } }, buyItems: [], impItems: [] };

/* ---------- api ---------- */
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = {}; try { data = await r.json(); } catch (e) {}
  if (r.status === 401 && path !== '/login') { showLogin(data.erro); throw { handled: true }; }
  if (!r.ok) throw { message: data.erro || 'Não foi possível concluir. Tente novamente.' };
  return data;
}
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); await loadData(); return r || true; }
  catch (e) { if (!e.handled) toast(e.message || 'Erro de conexão. Verifique a internet.', true); return false; }
}

/* ---------- money ---------- */
const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = n => Math.round((+n || 0) * 100) / 100;
const fm = (v, cur) => v == null || isNaN(v) ? '—' : (cur === 'BRL' ? 'R$ ' : 'US$ ') + nf2.format(v);
const toUsd = (v, cur) => cur === 'USD' ? v : (S.rate ? v / S.rate : null);
const toBrl = (v, cur) => cur === 'BRL' ? v : (S.rate ? v * S.rate : null);
const conv = (v, from, to) => to === 'USD' ? toUsd(v, from) : toBrl(v, from);
const fd = v => fm(conv(v, 'USD', S.disp), S.disp);
const today = () => new Date().toLocaleDateString('sv-SE');
const dayAdd = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };
const fDate = d => d ? String(d).split('-').reverse().join('/') : '';
const fTime = ts => ts ? new Date(+ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
// a sale keeps the dollar rate of the moment it was made: later rate changes do not alter its value
const saleIn = (s, cur) => cur === s.moeda ? +s.total : +s.cotacao ? (cur === 'USD' ? s.total / s.cotacao : s.total * s.cotacao) : conv(s.total, s.moeda, cur);
const saleUsd = s => saleIn(s, 'USD');
// profit of a sale: its price minus the cost saved with it, both at the sale's own rate; never printed on a note
const atRate = (usd, s, cur) => cur === 'USD' ? usd : usd * (+s.cotacao || S.rate || 0);
const saleProfit = (s, cur) => (saleIn(s, cur) || 0) - atRate(+s.custoUsd || 0, s, cur);
const marg = (p, t) => t ? (p / t * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
// today's unit cost of a product in a store, for what is not sold yet (cart and quotes)
const costNow = (pid, loja) => { const p = pid && S.products.find(x => x.id === pid); return p ? +(loja === 'SP' && p.custoSp != null ? p.custoSp : p.custo) || 0 : 0; };
const expProfit = (itens, loja, cur) => { const v = itens.reduce((a, i) => a + i.qtd * i.preco, 0), c = itens.reduce((a, i) => a + i.qtd * costNow(i.pid, loja), 0); const p = v - (cur === 'USD' ? c : c * (S.rate || 0)); return { p, v, txt: `lucro previsto ${fm(p, cur)} (${marg(p, v)})` }; };
const fRate = v => 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const PERMS = [
  ['dash', 'Dashboard', 'Ver o painel e as vendas de todas as lojas'],
  ['vendas_PY', 'Vender no Paraguay', 'Aba Vendas Paraguay'],
  ['vendas_SP', 'Vender em São Paulo', 'Aba Vendas São Paulo'],
  ['clientes', 'Clientes', 'Cadastro de clientes, histórico de compras, crédito e débito'],
  ['fornecedores', 'Negócios / Fornecedores', 'Contas com fornecedores: mercadoria a crédito e pagamentos'],
  ['lucro', 'Ver lucro e custos', 'Custo, lucro e margem nas vendas, no histórico, nos orçamentos e no dashboard'],
  ['cancelar', 'Cancelar operações', 'Vendas, compras e importações: desfaz no estoque e fica no histórico'],
  ['excluir', 'Excluir definitivamente', 'Apaga de vez o que foi cancelado, produtos, cotações e usuários inativos'],
  ['exportar', 'Exportar vendas', 'Baixar o histórico em CSV'],
  ['produtos', 'Cadastrar produtos', 'Criar, editar e excluir produtos'],
  ['compras', 'Compras e entradas', 'Dar entrada de mercadoria no estoque'],
  ['importacoes', 'Importações', 'Criar, acompanhar e receber importações'],
  ['cambio', 'Cotação do dólar', 'Atualizar a cotação do dia'],
  ['usuarios', 'Usuários e permissões', 'Cadastrar usuários e mudar permissões'],
];
const PRESET = { supervisor: PERMS.map(p => p[0]).filter(p => p !== 'excluir'), vendedor: ['vendas_PY'] };
const can = p => !!(S.me && (S.me.permissoes || []).includes(p));
const canStore = l => can('vendas_' + l);
const TAB_PERM = { cli: 'clientes', forn: 'fornecedores', dash: 'dash', PY: 'vendas_PY', SP: 'vendas_SP', buy: 'compras', trf: 'compras', imp: 'importacoes', fx: 'cambio', users: 'usuarios', nota: 'usuarios', bot: 'usuarios', bped: 'usuarios', shop: 'usuarios' };
const stockOf = (p, l) => +(p.estoque?.[l] ?? 0);
// SP units carry the freight paid to bring them, so their cost can be higher than in PY
const costOf = (p, l) => +(l === 'SP' && p.custoSp != null ? p.custoSp : p.custo) || 0;
const daysTo = d => d ? Math.round((new Date(d + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5) : null;
// expiry is month and year only (mm/aaaa); it is stored as the last day of that month
const fVal = d => d ? d.slice(5, 7) + '/' + d.slice(0, 4) : '';
function monthEnd(v) {
  const t = String(v || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})/), y, mo;
  if (m) { y = +m[1]; mo = +m[2]; } else if ((m = t.match(/^(\d{1,2})\/(\d{4})$/))) { y = +m[2]; mo = +m[1]; } else return '';
  if (!(mo >= 1 && mo <= 12)) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
}
// lots of a product in one store (both stores merged when l is empty), the one that expires first on top;
// stock beyond the sum of its lots has no lot
function lotsOf(p, l) {
  const out = [];
  for (const x of p.lotes || []) {
    if (l && x.loja !== l) continue;
    const e = out.find(o => o.lote === x.lote && o.validade === x.validade);
    if (e) { e.qtd += +x.qtd; if (!e.fornecedor) e.fornecedor = x.fornecedor || ''; } else out.push({ lote: x.lote, validade: x.validade, qtd: +x.qtd, fornecedor: x.fornecedor || '' });
  }
  const k = x => x.validade || '9999';
  return out.sort((a, b) => k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : a.lote.localeCompare(b.lote));
}
const noLotQty = (p, l) => l ? Math.max(0, stockOf(p, l) - lotsOf(p, l).reduce((a, x) => a + x.qtd, 0)) : noLotQty(p, 'PY') + noLotQty(p, 'SP');
const firstLot = (p, l) => lotsOf(p, l)[0] || null;
const lotKey = x => JSON.stringify([x.lote || '', x.validade || '']);
const lotName = x => [x.lote ? 'Lote ' + x.lote : 'Sem lote', x.validade ? 'val. ' + fVal(x.validade) : ''].filter(Boolean).join(' · ');
// Lote, Validade and Fornecedor cells of the stock tables: one line per lot with its quantity
function lotCells(p, l) {
  const L = lotsOf(p, l), free = noLotQty(p, l), n = v => (+v).toLocaleString('pt-BR');
  if (!L.length) return `<td class="num"><span class="hint">—</span></td><td><span class="hint">—</span></td><td><span class="hint">—</span></td>`;
  if (free > 0) L.push({ lote: '', validade: '', qtd: free });
  return `<td class="num lotc">${L.map(x => `<div>${x.lote ? esc(x.lote) : '<span class="hint">Sem lote</span>'} <span class="hint">· ${n(x.qtd)} un.</span></div>`).join('')}</td>`
    + `<td class="lotc" style="white-space:nowrap">${L.map(x => `<div>${valPill(x.validade)}</div>`).join('')}</td>`
    + `<td class="lotc">${L.map(x => `<div>${x.fornecedor ? esc(x.fornecedor) : '<span class="hint">—</span>'}</div>`).join('')}</td>`;
}
function valPill(d) {
  if (!d) return '<span class="hint">—</span>';
  const n = daysTo(d), cls = n < 0 ? 'bad' : n <= 90 ? 'warn' : '', t = n < 0 ? 'vencido' : n === 0 ? 'vence hoje' : n <= 90 ? `${n} dias` : '';
  return `<span class="num">${fVal(d)}</span>${t ? ` <span class="pill ${cls}">${t}</span>` : ''}`;
}
function priceFor(p, cur) { if (cur === 'BRL') { if (+p.precoBrl) return +p.precoBrl; return S.rate ? r2(+p.precoUsd * S.rate) : 0; } return +p.precoUsd || 0; }

function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; $('#toastHost').replaceChildren(t); clearTimeout(toast._t); toast._t = setTimeout(() => t.remove(), err ? 5200 : 2600); }
function armed(btn, label, original) {
  if (btn.classList.contains('armed')) return true;
  btn.classList.add('armed'); btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.textContent = original; } }, 4000);
  return false;
}

/* ---------- login / session ---------- */
function showLogin(msg) {
  S.me = null; clearInterval(S.poll);
  $('#app').hidden = true; $('#login').hidden = false;
  $('#lErr').hidden = !msg; $('#lErr').textContent = msg || '';
  $('#lPass').value = ''; setTimeout(() => $('#lUser').focus(), 30);
  loginFx();
}
/* login keypad: digits typed by tapping; on touch screens the phone keyboard stays closed for the password */
if (matchMedia('(pointer:coarse)').matches) $('#lPass').setAttribute('inputmode', 'none');
$('#lKeys').addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('#lKeys').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const p = $('#lPass'), k = b.dataset.k;
  p.value = k === 'c' ? '' : k === 'del' ? p.value.slice(0, -1) : (p.value + b.textContent).slice(0, 32);
  $('#lErr').hidden = true;
  if (navigator.vibrate) try { navigator.vibrate(8); } catch (x) {}
};
/* login background: dark trading screen (candles, price line, trade routes, rate ticker) */
function loginFx() {
  const tick = $('#loginTick');
  const fill = rate => {
    const r = rate ? `<span><b>USD/BRL</b>${rate.toFixed(2).replace('.', ',')} <span class="up">▲</span></span>` : '';
    const words = ['<span><b>PY</b>⇄ <b>SP</b></span>', '<span><b>USD</b>US$</span>', '<span><b>BRL</b>R$</span>', '<span><b>USDT</b>Tether</span>',
      '<span><b>IMPORT</b><span class="up">▲</span></span>', '<span><b>EXPORT</b><span class="up">▲</span></span>', '<span><b>CIUDAD DEL ESTE</b>⇄ <b>SÃO PAULO</b></span>', '<span><b>GLOBAL</b>OPERATIONS</span>', '<span><b>ADVANCED</b>TRADE</span>'];
    const one = (r + words.join('')); tick.innerHTML = one + one;
  };
  if (!tick.innerHTML) fill(null);
  fetch('/api/status', { credentials: 'same-origin' }).then(r => r.json()).then(st => fill(st.cotacao)).catch(() => {});
  const cv = $('#loginFx'); if (cv._run) return; cv._run = true;
  const ctx = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = 1, candles = [], line = [], t0 = performance.now(), last = 0, routes = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  function seed() {
    candles = []; let p = 100;
    for (let i = 0; i < 160; i++) { const o = p, c = o + rnd(-3, 3.2); candles.push({ o, c, h: Math.max(o, c) + rnd(.3, 2.2), l: Math.min(o, c) - rnd(.3, 2.2) }); p = c; }
    line = []; let q = 50; for (let i = 0; i < 220; i++) { q += rnd(-1.6, 1.7); q = Math.max(15, Math.min(85, q)); line.push(q); }
    const N = [[.08, .3], [.22, .72], [.4, .2], [.62, .62], [.8, .26], [.93, .7], [.5, .88]];
    routes = [[0, 2], [2, 4], [1, 3], [3, 5], [4, 5], [0, 1], [6, 3], [2, 3]].map(([a, b]) => ({ a: N[a], b: N[b], s: rnd(0, 1), v: rnd(.05, .11) }));
    routes.nodes = N;
  }
  function size() { dpr = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function draw(now) {
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, W, H);
    // grid
    ctx.strokeStyle = 'rgba(255,255,255,.035)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = (-(t * 8) % 48); x < W; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y < H; y += 48) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    // trade routes with moving cargo dots
    const P = n => [n[0] * W, n[1] * H];
    routes.forEach(r => {
      const [ax, ay] = P(r.a), [bx, by] = P(r.b), cx = (ax + bx) / 2, cy = Math.min(ay, by) - Math.abs(bx - ax) * .25;
      ctx.strokeStyle = 'rgba(201,162,78,.13)'; ctx.setLineDash([3, 6]); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke(); ctx.setLineDash([]);
      const u = (r.s + t * r.v) % 1, x = (1 - u) * (1 - u) * ax + 2 * (1 - u) * u * cx + u * u * bx, y = (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * cy + u * u * by;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 9); g.addColorStop(0, 'rgba(227,192,109,.9)'); g.addColorStop(1, 'rgba(227,192,109,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
    });
    routes.nodes.forEach((n, i) => { const [x, y] = P(n), k = .5 + .5 * Math.sin(t * 2 + i); ctx.fillStyle = 'rgba(227,192,109,.55)'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 7); ctx.fill(); ctx.strokeStyle = `rgba(227,192,109,${.25 * (1 - k)})`; ctx.beginPath(); ctx.arc(x, y, 4 + 10 * k, 0, 7); ctx.stroke(); });
    // price line (upper band) with gold area
    const step = 14, off = (t * 18) % step, sh = Math.floor(t * 18 / step);
    const lv = i => line[(i + sh) % line.length], top = H * .08, bh = H * .3;
    ctx.beginPath(); for (let i = 0, x = -off; x < W + step; i++, x += step) { const y = top + bh * (1 - lv(i) / 100); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = 'rgba(227,192,109,.5)'; ctx.lineWidth = 1.6; ctx.shadowColor = 'rgba(227,192,109,.6)'; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
    ctx.lineTo(W + step, top + bh); ctx.lineTo(-off, top + bh); ctx.closePath();
    const ag = ctx.createLinearGradient(0, top, 0, top + bh); ag.addColorStop(0, 'rgba(201,162,78,.12)'); ag.addColorStop(1, 'rgba(201,162,78,0)'); ctx.fillStyle = ag; ctx.fill();
    // candlesticks (lower band) + moving average
    const cw = W < 640 ? 7 : 9, gap = W < 640 ? 5 : 7, pitch = cw + gap, coff = (t * 12) % pitch, csh = Math.floor(t * 12 / pitch);
    const n = Math.ceil(W / pitch) + 2, vis = []; for (let i = 0; i < n; i++) vis.push(candles[(i + csh) % candles.length]);
    let lo = Infinity, hi = -Infinity; vis.forEach(c => { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); });
    const cTop = H * .55, cH = H * .36, Y = v => cTop + cH * (1 - (v - lo) / ((hi - lo) || 1));
    vis.forEach((c, i) => {
      const x = i * pitch - coff, up = c.c >= c.o; ctx.strokeStyle = ctx.fillStyle = up ? 'rgba(74,222,128,.32)' : 'rgba(248,113,113,.3)';
      ctx.beginPath(); ctx.moveTo(x + cw / 2, Y(c.h)); ctx.lineTo(x + cw / 2, Y(c.l)); ctx.lineWidth = 1; ctx.stroke();
      const y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c)); ctx.fillRect(x, y1, cw, Math.max(1.5, y2 - y1));
    });
    ctx.beginPath(); vis.forEach((c, i) => { const a = vis.slice(Math.max(0, i - 6), i + 1), m = a.reduce((s, k) => s + k.c, 0) / a.length, x = i * pitch - coff + cw / 2; i ? ctx.lineTo(x, Y(m)) : ctx.moveTo(x, Y(m)); });
    ctx.strokeStyle = 'rgba(96,165,250,.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  function loop(now) {
    if ($('#login').hidden) { cv._run = false; return; }
    if (now - last > 33) { last = now; draw(now); }
    requestAnimationFrame(loop);
  }
  seed(); size(); if (!cv._rz) { cv._rz = true; addEventListener('resize', () => { size(); if (still || !cv._run) draw(performance.now()); }); }
  if (still) { draw(performance.now()); cv._run = false; } else requestAnimationFrame(loop);
}
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#lGo').disabled = true; $('#lErr').hidden = true;
  try { const r = await api('/login', 'POST', { login: $('#lUser').value, senha: $('#lPass').value }); await enter(r.user); }
  catch (err) { $('#lErr').textContent = err.message || 'Não foi possível entrar.'; $('#lErr').hidden = false; }
  finally { $('#lGo').disabled = false; }
};
$('#logout').onclick = async () => { try { await api('/logout', 'POST', {}); } catch (e) {} showLogin(); };
$('#pwBtn').onclick = () => { $('#pwModal').hidden = false; $('#pwOld').value = ''; $('#pwNew').value = ''; $('#pwOld').focus(); };
$('#pwCancel').onclick = () => { $('#pwModal').hidden = true; };
$('#pwForm').onsubmit = async e => {
  e.preventDefault();
  try { await api('/me/senha', 'POST', { atual: $('#pwOld').value, nova: $('#pwNew').value }); $('#pwModal').hidden = true; toast('Senha alterada.'); }
  catch (err) { if (!err.handled) toast(err.message, true); }
};

async function enter(user) {
  S.me = user;
  $('#login').hidden = true; $('#app').hidden = false;
  $('#meName').textContent = user.nome; $('#meAv').textContent = user.nome.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  applyPerms();
  await loadData();
  const want = ls.get('trw_tab') || 'dash';
  show(allowedTab(want) ? want : ['dash', 'PY', 'SP', 'stock'].find(allowedTab));
  clearInterval(S.poll);
  S.poll = setInterval(checkVersion, 5000);
}
async function checkVersion() {
  if (!S.me || document.hidden) return;
  try { const r = await api('/version'); setLive(true); if (r.v !== S.v) await loadData(); }
  catch (e) { if (!e.handled) setLive(false); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
function setLive(ok) { $('#live').classList.toggle('off', !ok); $('#live span').textContent = ok ? 'Online' : 'Sem conexão'; }
async function loadData() {
  const d = await api('/data');
  Object.assign(S, { v: d.v, settings: d.settings, historico: d.historico, products: d.products, sales: d.sales, purchases: d.purchases, imports: d.imports, users: d.users, transfers: d.transfers || [], quotes: d.quotes || [], customers: d.customers || [], suppliers: d.suppliers || [], shopCats: d.shopCats || [] });
  S.rate = d.settings && +d.settings.cotacao || null;
  fillDatalists();
  // permissions changed by a supervisor take effect on the next refresh, without logging out
  if (d.me && JSON.stringify(d.me) !== JSON.stringify(S.me)) { S.me = d.me; applyPerms(); if (S.tab && !allowedTab(S.tab)) { show(['dash', 'PY', 'SP', 'stock'].find(allowedTab)); return setLive(true); } }
  setLive(true); refresh();
}

/* ---------- navigation ---------- */
function allowedTab(t) { return !!TITLES[t] && (t === 'orc' ? can('vendas_PY') || can('vendas_SP') : !TAB_PERM[t] || can(TAB_PERM[t])); }
function applyPerms() {
  const u = S.me, lojas = ['PY', 'SP'].filter(canStore);
  $('#meRole').textContent = (u.papel === 'supervisor' ? 'Supervisor' : 'Vendedor') + (lojas.length ? ' · ' + (lojas.length === 2 ? 'ambas as lojas' : LOJAS[lojas[0]].nome) : '');
  $$('[data-perm]').forEach(el => el.hidden = !can(el.dataset.perm));
  $$('#nav button').forEach(b => { b.hidden = !allowedTab(b.dataset.tab); });
  $$('#nav .nav-g').forEach(g => { g.hidden = !g.querySelector('button:not([hidden])'); });
}
$('#nav').onclick = e => { const b = e.target.closest('button'); if (b) { show(b.dataset.tab); $('#app').classList.remove('nav-open'); } };
$('#menuBtn').onclick = () => $('#app').classList.toggle('nav-open');
// Refresh button in the header and pull-down-to-refresh on phones. It reloads the data from the
// server without reloading the page, so a cart or form being filled in is not lost.
async function reloadAll() {
  if (reloadAll.busy) return; reloadAll.busy = true;
  const b = $('#reloadBtn'); b.classList.add('spin'); b.disabled = true;
  try { await loadData(); if (S.tab === 'bot') await loadBot(); toast('Página atualizada.'); }
  catch (e) { if (!e.handled) toast('Sem conexão com o servidor.', true); }
  finally { reloadAll.busy = false; b.classList.remove('spin'); b.disabled = false; }
}
$('#reloadBtn').onclick = reloadAll;
(() => {
  const ptr = $('#ptr'), MAX = 110, GO = 70;
  let y0 = null, dy = 0;
  const reset = () => { y0 = null; dy = 0; ptr.style.transform = ''; ptr.classList.remove('ready', 'pull'); };
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || window.scrollY > 0 || $('#app').classList.contains('nav-open') || $('#app').hidden) return;
    if (e.target.closest('.modal:not([hidden]), .sugg, .side, select, textarea')) return;
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { if (dy < 0) reset(); return; }
    const d = Math.min(MAX, dy * .5);
    ptr.classList.add('pull'); ptr.classList.toggle('ready', d >= GO);
    ptr.style.transform = `translate(-50%, ${d}px) rotate(${d * 3}deg)`;
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (y0 === null) return;
    const go = Math.min(MAX, dy * .5) >= GO; reset();
    if (go) { ptr.classList.add('busy'); reloadAll().finally(() => ptr.classList.remove('busy')); }
  });
  document.addEventListener('touchcancel', reset);
})();
// Phone layout: tables with more than 3 columns turn into one card per row (CSS under 640px).
// Each cell gets its column name as data-label so the card can show "Produto: …".
const mLabel = () => {
  for (const t of document.querySelectorAll('#main table')) {
    const hr = t.tHead && t.tHead.rows[t.tHead.rows.length - 1];
    if (!hr) continue;
    const names = [];
    for (const th of hr.cells) { const n = th.textContent.trim(); for (let i = 0; i < (th.colSpan || 1); i++) names.push(n); }
    t.classList.toggle('mcards', names.length > 3);
    if (names.length <= 3) continue;
    for (const sec of [...t.tBodies, t.tFoot].filter(Boolean)) for (const tr of sec.rows) {
      let col = 0;
      const wide = tr.cells.length === 1 || [...tr.cells].some(c => c.colSpan >= Math.max(3, names.length - 1));
      tr.classList.toggle('mrow-full', wide);
      for (const td of tr.cells) { const n = names[col] || ''; if (td.dataset.label !== n) td.dataset.label = n; col += td.colSpan || 1; }
    }
  }
};
let mT = 0;
new MutationObserver(() => { clearTimeout(mT); mT = setTimeout(mLabel, 60); }).observe($('#main'), { childList: true, subtree: true });
$('.main-col').addEventListener('click', e => { if ($('#app').classList.contains('nav-open') && !e.target.closest('#menuBtn')) $('#app').classList.remove('nav-open'); });
document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) show(g.dataset.goto); });
function show(t) {
  if (!allowedTab(t)) return;
  S.tab = t; ls.set('trw_tab', t);
  $$('#nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $$('.pane').forEach(p => p.hidden = p.id !== 'pane-' + t);
  $('#pageTitle').textContent = TITLES[t];
  { const g = $(`#nav [data-tab="${t}"]`)?.closest('.nav-g')?.firstElementChild; $('#pageCrumb').textContent = g ? 'GOAT  /  ' + g.textContent : 'GOAT'; }
  refresh(); if (t === 'PY' || t === 'SP') setTimeout(() => $('#q-' + t)?.focus(), 30);
}
function refresh() {
  if (!S.me) return;
  $('#rateV').textContent = S.rate ? 'R$ ' + S.rate.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : 'não definido';
  const at = S.settings?.atualizadoEm, isToday = at && new Date(+at).toLocaleDateString('sv-SE') === today();
  $('#rateWhen').textContent = at ? (isToday ? 'hoje ' + fTime(at) : 'em ' + new Date(+at).toLocaleDateString('pt-BR')) : '';
  $('#rateWhen').className = 'when' + (at && !isToday ? ' pill warn' : '');
  $('#noRate').hidden = !!S.rate;
  ({ dash: renderDash, PY: () => renderSaleData('PY'), SP: () => renderSaleData('SP'), orc: renderOrc, hist: renderHist, cli: renderCli, forn: renderForn, tab: renderTab, buy: renderBuy, trf: renderTrf, imp: renderImp, prod: renderProd, stock: renderStock, stPY: () => renderStore('PY'), stSP: () => renderStore('SP'), fx: renderFx, users: renderUsers, nota: renderNota, bot: renderBot, bped: renderBped, shop: renderShop })[S.tab]?.();
}

/* ---------- sale panes ---------- */
function buildSalePane(l) {
  const c = S.carts[l];
  $('#pane-' + l).innerHTML = `
  <div class="sale">
    <div class="card">
      <div class="search-row">
        <div class="search"><input type="text" id="q-${l}" autocomplete="off" placeholder="Código ou nome do produto e Enter"><div class="sugg" id="sg-${l}" hidden></div></div>
        <select id="pl-${l}" class="prod-pick" aria-label="Produtos em estoque"></select>
      </div>
      <div class="tablewrap"><table class="cart"><thead><tr><th>Produto</th><th class="r">Qtd</th><th class="r">Preço un.</th><th class="r">Subtotal</th><th></th></tr></thead><tbody id="cart-${l}"></tbody></table></div>
      <div class="empty" id="ce-${l}">Digite o código ou o nome do produto e tecle Enter. Se o produto não estiver cadastrado, ele entra como item avulso e você informa o preço.</div>
    </div>
    <aside class="card checkout">
      <div class="editbar row between" id="ed-${l}" hidden><b id="edt-${l}"></b><button class="btn small" id="edx-${l}">Cancelar edição</button></div>
      <div class="row between"><span class="lbl">Moeda da venda</span><div class="seg" id="cur-${l}"><button data-c="USD">US$</button><button data-c="BRL">R$</button></div></div>
      <div><span class="lbl">Total</span><div class="total" id="tot-${l}">—</div><div class="equiv" id="eq-${l}"></div></div>
      ${l === 'PY' ? `<label class="envsw" id="envw-${l}"><input type="checkbox" id="env-${l}"><span><b>Nota enviada p/ estoque São Paulo</b><small>As unidades saem do Paraguay e entram no estoque de São Paulo, sem registrar venda.</small></span></label>
      <div class="envbox" id="envb-${l}" hidden>
        <label class="field"><span class="lbl">Freteiro</span><input type="text" id="efr-${l}" list="dlFrt" autocomplete="off" placeholder="Nome do freteiro"></label>
        <div class="fields" style="grid-template-columns:1fr 1fr;gap:10px"><label class="field"><span class="lbl">Frete (%)</span><input type="number" id="efp-${l}" min="0" step="0.01" placeholder="Ex.: 8"></label><label class="field"><span class="lbl" id="efvl-${l}">Frete (valor)</span><input type="number" id="efv-${l}" min="0" step="0.01" placeholder="Ex.: 25"></label></div>
        <div class="hint" id="efh-${l}">A mesma % do frete é somada ao custo de cada produto em São Paulo.</div>
      </div>` : ''}
      <div id="payw-${l}"><span class="lbl">Pagamento</span><div class="pays" id="pay-${l}" style="margin-top:6px">${PAYS.map(p => `<button data-p="${p}">${p}</button>`).join('')}</div></div>
      <label class="field" id="cliw-${l}"><span class="lbl">Cliente (opcional)</span><input type="text" id="cli-${l}" list="dlCli" autocomplete="off" placeholder="Nome ou telefone"></label>
      <button class="btn primary go" id="go-${l}">Registrar venda</button>
      <div class="hint">Atalhos: <span class="kbd">Enter</span> adiciona produto · <span class="kbd">F2</span> registra a venda</div>
    </aside>
  </div>
  <div class="card">
    <div class="row between"><h2>Vendas de hoje · ${LOJAS[l].nome}</h2><div class="row" id="ts-${l}"></div></div>
    <div class="tablewrap" id="today-${l}"></div>
  </div>
  ${l === 'PY' ? `<div class="card" id="envc-${l}"><div class="row between"><h2>Notas enviadas p/ estoque São Paulo</h2><div class="row" id="ens-${l}"></div></div><div class="tablewrap" id="envl-${l}"></div></div>` : ''}`;
  $('#edx-' + l).onclick = () => saleEditEnd(l);
  $('#pl-' + l).onchange = e => { const p = S.products.find(x => x.id === +e.target.value); e.target.value = ''; if (p) { addToCart(l, p); $('#q-' + l).focus(); } };
  const q = $('#q-' + l), sg = $('#sg-' + l); let hits = [], hi = 0;
  const drawSugg = () => {
    const t = q.value.trim().toLowerCase();
    if (!t) { sg.hidden = true; hits = []; return; }
    hits = S.products.filter(p => (p.codigo || '').toLowerCase() === t).concat(S.products.filter(p => (p.codigo || '').toLowerCase() !== t && ((p.codigo || '').toLowerCase().startsWith(t) || p.nome.toLowerCase().includes(t)))).slice(0, 7);
    hi = Math.min(hi, Math.max(hits.length - 1, 0));
    sg.innerHTML = hits.map((p, i) => `<button data-i="${i}" class="${i === hi ? 'on' : ''}"><span><span class="code">${esc(p.codigo || '')}</span> ${esc(p.nome)}</span><span class="row" style="gap:8px"><span class="num">${fm(priceFor(p, c.cur), c.cur)}</span>${(fl => (fl?.lote ? `<span class="hint">Lote ${esc(fl.lote)}</span>` : '') + (fl?.validade ? `<span class="pill ${daysTo(fl.validade) < 0 ? 'bad' : daysTo(fl.validade) <= 90 ? 'warn' : ''}">val. ${fVal(fl.validade)}</span>` : ''))(firstLot(p, l))}<span class="pill ${stockOf(p, l) <= 0 ? 'bad' : ''}">${stockOf(p, l)} em estoque</span></span></button>`).join('')
      + `<button data-i="-1" class="${hits.length ? '' : 'on'}"><span>Adicionar “${esc(q.value.trim())}” como item avulso</span><span class="hint">Enter</span></button>`;
    sg.hidden = false;
  };
  const pick = i => { if (i >= 0 && hits[i]) addToCart(l, hits[i]); else if (q.value.trim()) addToCart(l, null, q.value.trim()); q.value = ''; hi = 0; sg.hidden = true; if (i >= 0) q.focus(); };
  q.oninput = () => { hi = 0; drawSugg(); };
  q.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(hi + 1, hits.length - 1); drawSugg(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(hi - 1, 0); drawSugg(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!q.value.trim()) return; pick(hits.length ? hi : -1); }
    else if (e.key === 'Escape') { sg.hidden = true; }
  };
  q.onblur = () => setTimeout(() => sg.hidden = true, 150);
  sg.onmousedown = e => e.preventDefault();
  sg.onclick = e => { const b = e.target.closest('button'); if (b) pick(+b.dataset.i); };
  $('#cur-' + l).onclick = e => {
    const b = e.target.closest('button'); if (!b || b.dataset.c === c.cur) return;
    if (c.items.length && !S.rate) return toast('Defina a cotação do dólar antes de trocar a moeda.', true);
    c.items.forEach(it => it.preco = r2(conv(it.preco, c.cur, b.dataset.c))); c.cur = b.dataset.c; renderCart(l); fillPick(l);
  };
  $('#pay-' + l).onclick = e => { const b = e.target.closest('button'); if (b) { c.pay = b.dataset.p; renderCart(l); } };
  $('#go-' + l).onclick = () => finishSale(l);
  if ($('#env-' + l)) {
    $('#env-' + l).onchange = e => { c.env = e.target.checked; renderCart(l); };
    $('#efr-' + l).oninput = e => { c.freteiro = e.target.value; };
    $('#efp-' + l).oninput = e => { c.fretePct = Math.max(0, +e.target.value || 0); const sub = cartSub(c); $('#efv-' + l).value = c.fretePct && sub ? r2(sub * c.fretePct / 100) : ''; renderTotals(l); };
    $('#efv-' + l).oninput = e => { const v = Math.max(0, +e.target.value || 0), sub = cartSub(c); c.fretePct = sub ? Math.round(v / sub * 1e4) / 100 : 0; $('#efp-' + l).value = c.fretePct || ''; renderTotals(l); };
  }
  const cart = $('#cart-' + l);
  cart.addEventListener('input', e => {
    const it = c.items[+e.target.dataset.i]; if (!it) return;
    if (e.target.dataset.f === 'lot') { it.lk = e.target.value; renderCart(l); return; }
    if (e.target.dataset.f === 'q') it.qtd = Math.max(0, +e.target.value || 0); else it.preco = Math.max(0, +e.target.value || 0);
    renderTotals(l); const sub = e.target.closest('tr').querySelector('.sub'); if (sub) sub.textContent = fm(it.qtd * it.preco, c.cur);
  });
  cart.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); q.focus(); } });
  cart.addEventListener('click', e => { const b = e.target.closest('.x'); if (b) { c.items.splice(+b.dataset.i, 1); renderCart(l); q.focus(); } });
  renderCart(l);
}
document.addEventListener('keydown', e => { if (e.key === 'F2' && (S.tab === 'PY' || S.tab === 'SP')) { e.preventDefault(); finishSale(S.tab); } });

function addToCart(l, p, freeName) {
  const c = S.carts[l];
  if (p) { const ex = c.items.find(i => i.pid === p.id); if (ex) ex.qtd += 1; else c.items.push({ pid: p.id, nome: p.nome, codigo: p.codigo || '', lk: '', qtd: 1, preco: priceFor(p, c.cur) }); }
  else c.items.push({ pid: null, nome: freeName, codigo: '', qtd: 1, preco: 0 });
  renderCart(l);
  if (!p) { const ins = $$(`#cart-${l} input[data-f="p"]`); ins[ins.length - 1]?.focus(); ins[ins.length - 1]?.select(); }
}
function renderCart(l) {
  const c = S.carts[l];
  $$('#cur-' + l + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === c.cur));
  $$('#pay-' + l + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === c.pay));
  $('#ce-' + l).hidden = c.items.length > 0;
  $('#ed-' + l).hidden = !c.editId; $('#edt-' + l).textContent = c.editId ? `Editando a venda nº ${c.editId}` : '';
  const env = isEnv(c, l);
  if ($('#env-' + l)) { $('#envw-' + l).hidden = !!c.editId || !can('compras'); $('#envc-' + l).hidden = !can('compras'); $('#env-' + l).checked = env; $('#envb-' + l).hidden = !env; $('#envw-' + l).classList.toggle('on', env); }
  $('#payw-' + l).hidden = env; $('#cliw-' + l).hidden = env;
  $('#go-' + l).textContent = c.editId ? 'Salvar alterações' : env ? 'Enviar para estoque São Paulo' : 'Registrar venda';
  $('#cart-' + l).innerHTML = c.items.map((it, i) => `<tr><td>${it.codigo ? `<span class="num hint">${esc(it.codigo)}</span> ` : ''}${esc(it.nome)}${it.pid ? '' : ' <span class="pill">avulso</span>'}${lotPick(it, l, i)}</td>
    <td class="r"><input class="q" type="number" min="0" step="1" value="${it.qtd}" data-i="${i}" data-f="q" aria-label="Quantidade"></td>
    <td class="r"><input type="number" min="0" step="0.01" value="${it.preco}" data-i="${i}" data-f="p" aria-label="Preço unitário"></td>
    <td class="r num sub">${fm(it.qtd * it.preco, c.cur)}</td><td><button class="x" data-i="${i}" aria-label="Remover">×</button></td></tr>`).join('');
  renderTotals(l);
}
// which lot the units come out of: by default the one that expires first; the seller can pick another
function lotPick(it, l, i) {
  const p = it.pid && S.products.find(x => x.id === it.pid); if (!p) return '';
  const L = lotsOf(p, l), free = noLotQty(p, l);
  if (!L.length && !it.lk) return '';
  const opts = L.map(x => ({ k: lotKey(x), t: `${lotName(x)} · ${x.qtd} un.`, x })).concat(free > 0 ? [{ k: lotKey({}), t: `Sem lote · ${free} un.`, x: { lote: '', validade: '' } }] : []);
  // a sale being edited keeps its own lot even when none of it is left in stock
  if (it.lk && !opts.some(o => o.k === it.lk)) { const [lote, validade] = JSON.parse(it.lk); opts.unshift({ k: it.lk, t: `${lotName({ lote, validade })} · desta venda`, x: { lote, validade } }); }
  if (!L.length) L.push(opts[0].x);
  const cur = opts.find(o => o.k === it.lk) || null, shown = cur ? cur.x : L[0];
  const venc = shown.validade && daysTo(shown.validade) < 0 ? ' <span class="pill bad">vencido</span>' : '';
  return `<div class="hint lotpick"><select data-i="${i}" data-f="lot" aria-label="Lote"><option value="">${esc(lotName(L[0]))} (vence primeiro)</option>${opts.map(o => `<option value="${esc(o.k)}" ${o.k === it.lk ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select>${venc}</div>`;
}
const cartSub = c => c.items.reduce((s, i) => s + i.qtd * i.preco, 0);
const isEnv = (c, l) => !!(c.env && !c.editId && $('#env-' + l) && can('compras'));
function renderTotals(l) {
  const c = S.carts[l], env = isEnv(c, l), sub = cartSub(c), fv = env ? r2(sub * (c.fretePct || 0) / 100) : 0, tot = sub + fv, o = c.cur === 'USD' ? 'BRL' : 'USD';
  if (env) { $('#efvl-' + l).textContent = `Frete (${c.cur === 'BRL' ? 'R$' : 'US$'})`; if (document.activeElement !== $('#efv-' + l)) $('#efv-' + l).value = c.fretePct && sub ? r2(sub * c.fretePct / 100) : ''; $('#efh-' + l).textContent = c.fretePct ? `Mercadoria ${fm(sub, c.cur)} + frete ${nNum(c.fretePct)}% ${fm(fv, c.cur)}. A mesma % é somada ao custo de cada produto em São Paulo.` : 'A mesma % do frete é somada ao custo de cada produto em São Paulo.'; }
  $('#tot-' + l).textContent = fm(tot, c.cur);
  $('#eq-' + l).innerHTML = esc(S.rate ? '≈ ' + fm(conv(tot, c.cur, o), o) : 'Cotação não definida') + (can('lucro') && c.items.length && !env ? '<br>' + esc(expProfit(c.items, l, c.cur).txt) : '');
  $('#go-' + l).disabled = !c.items.length || !S.rate || S.saving;
}
async function finishSale(l) {
  const c = S.carts[l]; if (S.saving) return;
  const items = c.items.filter(i => i.qtd > 0);
  if (!items.length) return toast('Adicione pelo menos um produto.', true);
  if (!S.rate) return toast('Defina a cotação do dólar antes de vender.', true);
  if (items.some(i => !(i.preco > 0))) return toast('Há item sem preço. Informe o preço antes de registrar.', true);
  if (isEnv(c, l)) return sendToSP(l, items);
  S.saving = true; renderTotals(l);
  const r = await act(() => api(c.editId ? '/sales/' + c.editId : '/sales', c.editId ? 'PUT' : 'POST', { loja: l, moeda: c.cur, pagamento: c.pay, cliente: $('#cli-' + l).value, orcamentoId: c.quoteId || null, itens: items.map(i => ({ pid: i.pid, nome: i.nome, qtd: i.qtd, preco: i.preco, lotePref: i.lk ? (([lote, validade]) => ({ lote, validade }))(JSON.parse(i.lk)) : null })) }));
  S.saving = false;
  if (r) { if (c.editId) toast('Venda alterada e estoque corrigido.'); c.items = []; c.quoteId = null; c.editId = null; $('#cli-' + l).value = ''; renderCart(l); $('#q-' + l).focus(); askDoc(r.sale, () => $('#q-' + l).focus()); }
  renderTotals(l);
}
// "Nota enviada p/ estoque São Paulo": the cart becomes a transfer PY → SP with the freight %, and its note can be printed or sent
async function sendToSP(l, items) {
  const c = S.carts[l];
  const av = items.find(i => !i.pid); if (av) return toast(`“${av.nome}” é item avulso. Só produtos cadastrados podem ir para o estoque de São Paulo.`, true);
  if ((c.fretePct || 0) > 100) return toast('Frete acima de 100%. Confira a porcentagem.', true);
  S.saving = true; renderTotals(l);
  const r = await act(() => api('/transfers', 'POST', { moeda: c.cur, freteiro: c.freteiro || '', fretePct: c.fretePct || 0, itens: items.map(i => ({ pid: i.pid, qtd: i.qtd, preco: i.preco, lotePref: i.lk ? (([lote, validade]) => ({ lote, validade }))(JSON.parse(i.lk)) : null })) }), 'Nota enviada. Estoque movido para São Paulo.');
  S.saving = false;
  if (r) { c.items = []; c.env = false; c.fretePct = 0; c.freteiro = ''; ['efr', 'efp', 'efv'].forEach(k => $(`#${k}-${l}`).value = ''); renderCart(l); askDoc(envDoc(r.transfer), () => $('#q-' + l).focus()); }
  renderTotals(l);
}
// a transfer as a note: the cart prices when it came from Vendas Paraguay, the cost otherwise
function envDoc(t) {
  const priced = (t.itens || []).every(i => i.preco != null), moeda = priced ? (t.moeda || 'USD') : 'USD';
  const itens = (t.itens || []).map(i => ({ ...i, preco: priced ? +i.preco : +i.custo }));
  const subtotal = r2(itens.reduce((a, i) => a + i.qtd * i.preco, 0)), pct = +t.fretePct || 0, valor = r2(subtotal * pct / 100);
  return { kind: 'envio', id: t.id, data: t.data, ts: t.ts, loja: 'PY', moeda, itens, subtotal, total: r2(subtotal + valor), cotacao: +t.cotacao || S.rate, vendedorNome: t.criadoPor, cancelada: t.cancelada, frete: pct || t.freteiro ? { freteiro: t.freteiro, pct, valor } : null };
}
function renderEnvList(l) {
  const el = $('#envl-' + l); if (!el) return;
  $('#envc-' + l).hidden = !can('compras'); $('#envw-' + l).hidden = !can('compras') || !!S.carts[l].editId; if (!can('compras')) return;
  const L = S.transfers.slice(0, 60), ok = L.filter(t => !t.cancelada && t.data === today());
  $('#ens-' + l).innerHTML = `<span class="pill">${ok.length} hoje</span>`;
  el.innerHTML = L.length ? `<table><thead><tr><th>Data</th><th>Itens</th><th>Freteiro</th><th class="r">Frete</th><th>Enviado por</th><th class="r">Valor da nota</th><th></th></tr></thead><tbody>${L.map(t => { const d = envDoc(t);
    return `<tr class="${t.cancelada ? 'cancel' : ''}"><td class="num">${fDate(t.data)}<div class="hint">${fTime(t.ts)}</div></td><td style="min-width:260px">${itemLines(d.itens, d.moeda)}</td><td>${esc(t.freteiro || '—')}</td><td class="r num">${nNum(+t.fretePct || 0)}%<div class="hint">${fm(d.frete ? d.frete.valor : 0, d.moeda)}</div></td><td>${esc(t.criadoPor)}</td><td class="r num"><b>${fm(d.total, d.moeda)}</b><div class="hint">${fm(saleIn(d, d.moeda === 'USD' ? 'BRL' : 'USD'), d.moeda === 'USD' ? 'BRL' : 'USD')}</div></td><td class="r" style="white-space:nowrap"><button class="btn small" data-tprint="${t.id}">Imprimir</button> <button class="btn small" data-twa="${t.id}">WhatsApp</button> ${t.cancelada ? '<span class="pill bad">cancelada</span>' + (can('excluir') ? ` <button class="btn small danger" data-delt="${t.id}">Excluir</button>` : '') : can('cancelar') ? `<button class="btn small danger" data-cancelt="${t.id}">Cancelar</button>` : ''}</td></tr>`; }).join('')}</tbody></table>`
    : '<div class="empty">Nenhuma nota enviada para São Paulo ainda. Marque “Nota enviada p/ estoque São Paulo” ao fechar a nota acima.</div>';
}
document.addEventListener('click', e => {
  const tp = e.target.closest('[data-tprint]'), tw = e.target.closest('[data-twa]'), t = tp || tw ? S.transfers.find(x => x.id === +(tp || tw).dataset[tp ? 'tprint' : 'twa']) : null;
  if (t) (tp ? printNota : openWa)(envDoc(t));
});
// one product per line: quantity, name, lot and the line total
function itemLines(itens, cur, more) {
  return `<div class="itlist">${(itens || []).map(i => `<div class="it"><div><span class="num">${i.qtd}×</span> ${esc(i.nome)}${i.lote ? ` <span class="hint">lote ${esc(i.lote)}</span>` : ''}${cur && i.preco != null ? `<span class="num hint itv">${fm(i.qtd * i.preco, cur)}</span>` : ''}</div>${more ? more(i) : ''}</div>`).join('')}</div>`;
}
// under each sold item: unit cost and price, and the profit of the line with its margin
const itemProfit = s => i => { if (i.custoUsd == null) return ''; const cu = atRate(+i.custoUsd, s, s.moeda), v = i.qtd * i.preco, p = v - i.qtd * cu;
  return `<div class="itp num">custo ${fm(cu, s.moeda)} · venda ${fm(i.preco, s.moeda)} · <span class="${p < 0 ? 'neg' : 'pos'}">lucro ${fm(p, s.moeda)} (${marg(p, v)})</span>${i.ce ? ' · custo estimado' : ''}</div>`; };
const profitCell = s => { const o = s.moeda === 'USD' ? 'BRL' : 'USD', p = saleProfit(s, s.moeda);
  return `<td class="r num"><b class="${p < 0 ? 'neg' : 'pos'}">${fm(p, s.moeda)}</b><div class="hint">${fm(saleProfit(s, o), o)}</div><div class="hint">margem ${marg(p, +s.total)}</div></td>`; };
function saleRow(s, opts = {}) {
  const itens = itemLines(s.itens, s.moeda, can('lucro') ? itemProfit(s) : null);
  const o = s.moeda === 'USD' ? 'BRL' : 'USD';
  const actn = `<span style="white-space:nowrap"><button class="btn small" data-print="${s.id}" title="Imprimir nota">Imprimir</button> <button class="btn small" data-wa="${s.id}" title="Enviar nota pelo WhatsApp">WhatsApp</button>${can('cancelar') && can('vendas_' + s.loja) && !s.cancelada ? ` <button class="btn small" data-edits="${s.id}">Editar</button>` : ''}${can('cancelar') && !s.cancelada ? ` <button class="btn small danger" data-cancel="${s.id}">Cancelar</button>` : (s.cancelada ? ' <span class="pill bad">cancelada</span>' + (can('excluir') ? ` <button class="btn small danger" data-dels="${s.id}">Excluir</button>` : '') : '')}</span>`;
  return `<tr class="${s.cancelada ? 'cancel' : ''}">${opts.date ? `<td class="num">${fDate(s.data)}</td>` : ''}<td class="num">${fTime(s.ts)}</td>${opts.loja ? `<td><span class="pill ${s.loja.toLowerCase()}">${s.loja}</span></td>` : ''}<td style="min-width:280px;max-width:460px">${itens}${s.cliente ? `<div class="hint">${esc(s.cliente)}</div>` : ''}</td><td>${esc(s.vendedorNome)}</td><td>${esc(s.pagamento)}</td><td class="r num"><b>${fm(s.total, s.moeda)}</b><div class="hint">${fm(saleIn(s, o), o)}</div>${+s.cotacao ? `<div class="hint">câmbio ${fRate(s.cotacao)}</div>` : ''}</td>${can('lucro') ? profitCell(s) : ''}<td class="r">${actn}</td></tr>`;
}
const saleHead = (opts = {}) => `<thead><tr>${opts.date ? '<th>Data</th>' : ''}<th>Hora</th>${opts.loja ? '<th>Loja</th>' : ''}<th>Itens</th><th>Vendedor</th><th>Pagamento</th><th class="r">Valor</th>${can('lucro') ? '<th class="r">Lucro</th>' : ''}<th></th></tr></thead>`;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-cancel]'); if (!b || !can('cancelar')) return;
  if (!armed(b, 'Confirmar', 'Cancelar')) return;
  b.disabled = true; await act(() => api(`/sales/${b.dataset.cancel}/cancel`, 'POST', {}), 'Venda cancelada e estoque devolvido.');
});
// cancel a purchase / permanently erase cancelled sales and purchases
document.addEventListener('click', async e => {
  const ci = e.target.closest('[data-canceli]'), di = e.target.closest('[data-deli]'), df = e.target.closest('[data-delfx]'), du = e.target.closest('[data-delu]');
  if (ci) { if (!armed(ci, 'Confirmar', 'Cancelar')) return; ci.disabled = true; await act(() => api(`/imports/${ci.dataset.canceli}/cancel`, 'POST', {}), 'Importação cancelada.'); }
  if (di) { if (!armed(di, 'Apagar de vez?', 'Excluir')) return; di.disabled = true; await act(() => api(`/imports/${di.dataset.deli}`, 'DELETE', {}), 'Importação excluída do sistema.'); }
  if (df) { if (!armed(df, 'Apagar de vez?', 'Excluir')) return; df.disabled = true; await act(() => api(`/cotacoes/${df.dataset.delfx}`, 'DELETE', {}), 'Cotação excluída do histórico.'); }
  if (du) { if (!armed(du, 'Apagar de vez?', 'Excluir')) return; du.disabled = true; await act(() => api(`/users/${du.dataset.delu}`, 'DELETE', {}), 'Usuário excluído do sistema.'); }
  const ct = e.target.closest('[data-cancelt]'), dt = e.target.closest('[data-delt]');
  if (ct) { if (!armed(ct, 'Confirmar', 'Cancelar')) return; ct.disabled = true; await act(() => api(`/transfers/${ct.dataset.cancelt}/cancel`, 'POST', {}), 'Transferência cancelada. As unidades voltaram ao Paraguay.'); }
  if (dt) { if (!armed(dt, 'Apagar de vez?', 'Excluir')) return; dt.disabled = true; await act(() => api(`/transfers/${dt.dataset.delt}`, 'DELETE', {}), 'Transferência excluída do sistema.'); }
  const cp = e.target.closest('[data-cancelp]'), ds = e.target.closest('[data-dels]'), dp = e.target.closest('[data-delp2]');
  if (cp) { if (!armed(cp, 'Confirmar', 'Cancelar')) return; cp.disabled = true; await act(() => api(`/purchases/${cp.dataset.cancelp}/cancel`, 'POST', {}), 'Compra cancelada e estoque ajustado.'); }
  if (ds) { if (!armed(ds, 'Apagar de vez?', 'Excluir')) return; ds.disabled = true; await act(() => api(`/sales/${ds.dataset.dels}`, 'DELETE', {}), 'Venda excluída do sistema.'); }
  if (dp) { if (!armed(dp, 'Apagar de vez?', 'Excluir')) return; dp.disabled = true; await act(() => api(`/purchases/${dp.dataset.delp2}`, 'DELETE', {}), 'Compra excluída do sistema.'); }
});
// list of every product with stock in this store, to pick without typing
function fillPick(l) {
  const sel = $('#pl-' + l); if (!sel || document.activeElement === sel) return;
  const c = S.carts[l], av = S.products.filter(p => stockOf(p, l) > 0);
  sel.innerHTML = `<option value="">${av.length ? `Produtos em estoque (${av.length})` : 'Nenhum produto em estoque'}</option>` + av.map(p => `<option value="${p.id}">${esc((p.codigo ? p.codigo + ' · ' : '') + p.nome)}${firstLot(p, l)?.lote ? ' · lote ' + esc(firstLot(p, l).lote) : ''} — ${stockOf(p, l)} un. · ${fm(priceFor(p, c.cur), c.cur)}</option>`).join('');
}
function renderSaleData(l) {
  fillPick(l);
  // the sale being edited may have been cancelled meanwhile on another computer
  const ce = S.carts[l].editId; if (ce && !S.sales.find(x => x.id === ce && !x.cancelada)) { saleEditEnd(l); toast('A venda em edição foi cancelada.', true); }
  if (S.carts[l].items.length) renderTotals(l);
  const list = S.sales.filter(s => s.loja === l && s.data === today());
  const ok = list.filter(s => !s.cancelada), cur = LOJAS[l].cur, o = cur === 'USD' ? 'BRL' : 'USD', tot = c => ok.reduce((a, s) => a + (saleIn(s, c) || 0), 0);
  $('#ts-' + l).innerHTML = `<span class="pill">${ok.length} vendas</span><span class="pill ${l.toLowerCase()} num">${fm(tot(cur), cur)}</span><span class="pill num">${fm(tot(o), o)}</span>${can('lucro') ? `<span class="pill num">lucro ${fm(ok.reduce((a, s) => a + saleProfit(s, cur), 0), cur)}</span>` : ''}`;
  renderEnvList(l);
  $('#today-' + l).innerHTML = list.length ? `<table>${saleHead()}<tbody>${list.map(s => saleRow(s)).join('')}</tbody></table>` : '<div class="empty">Nenhuma venda hoje nesta loja ainda.</div>';
}

/* ---------- dashboard ---------- */
$('#period').onclick = e => { const b = e.target.closest('button'); if (b) { S.period = b.dataset.p; ls.set('trw_period', S.period); renderDash(); } };
$('#dispCur').onclick = e => { const b = e.target.closest('button'); if (b) { S.disp = b.dataset.c; ls.set('trw_disp', S.disp); renderDash(); } };
function periodStart() { const t = today(), p = S.period; if (p === 'today') return t; if (p === 'month') return t.slice(0, 8) + '01'; if (p === 'year') return t.slice(0, 5) + '01-01'; return dayAdd(t, -(+p - 1)); }
function bars(el, rows, color) {
  const max = Math.max(...rows.map(r => r.v), 0);
  el.innerHTML = rows.length ? rows.map(r => `<div class="bar"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.label}</span><span class="num">${r.text}</span><div class="track">${(r.parts || [{ v: r.v, c: color }]).map(p => `<i style="width:${max ? p.v / max * 100 : 0}%;background:${p.c}"></i>`).join('')}</div></div>`).join('') : '<div class="empty">Sem vendas no período.</div>';
}
const IMP_COST = [['frete', 'iFrete'], ['seguro', 'iSeg'], ['despacho', 'iDesp'], ['impostos', 'iTax'], ['outros', 'iOut']];
function impCalc(imp) { const fob = (imp.itens || []).reduce((a, i) => a + i.qtd * i.fob, 0); const extra = IMP_COST.reduce((a, [k]) => a + (+imp.custos?.[k] || 0), 0); return { fob, extra, total: fob + extra, fator: fob ? (fob + extra) / fob : 1 }; }
function renderDash() {
  $$('#period button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.period));
  $$('#dispCur button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === S.disp));
  const from = periodStart(), t = today();
  const sales = S.sales.filter(s => !s.cancelada && s.data >= from && s.data <= t);
  const D = S.disp, alt = D === 'USD' ? 'BRL' : 'USD', fmD = v => fm(v, D);
  const sum = (arr, c = D) => arr.reduce((a, s) => a + (saleIn(s, c) || 0), 0);
  const py = sales.filter(s => s.loja === 'PY'), sp = sales.filter(s => s.loja === 'SP');
  const tot = sum(sales), profit = sales.reduce((a, s) => a + saleProfit(s, D), 0);
  const buys = S.purchases.filter(p => !p.cancelada && p.data >= from && p.data <= t), buyUsd = buys.reduce((a, p) => a + (toUsd(p.total, p.moeda) || 0), 0);
  const openImp = S.imports.filter(i => !i.recebida && !i.cancelada);
  const items = sales.reduce((a, s) => a + (s.itens || []).reduce((b, i) => b + i.qtd, 0), 0);
  const k = (cls, label, v, sub) => `<div class="kpi ${cls}"><span class="lbl">${label}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#kpis').innerHTML =
    k('', 'Faturamento total', fmD(tot), fm(sum(sales, alt), alt)) +
    k('py', 'Paraguay', fmD(sum(py)), `${py.length} vendas · ${tot ? Math.round(sum(py) / tot * 100) : 0}%`) +
    k('sp', 'São Paulo', fmD(sum(sp)), `${sp.length} vendas · ${tot ? Math.round(sum(sp) / tot * 100) : 0}%`) +
    (can('lucro') ? k('', 'Lucro bruto', fmD(profit), `margem ${marg(profit, tot)} · ${fm(sales.reduce((a, s) => a + saleProfit(s, alt), 0), alt)}`) : '') +
    k('', 'Ticket médio', fmD(sales.length ? tot / sales.length : 0), `${sales.length} vendas · ${items} itens`) +
    k('', 'Compras no período', fd(buyUsd), `${buys.length} entradas`) +
    k('py', 'Importações em andamento', fd(openImp.reduce((a, i) => a + impCalc(i).total, 0)), `${openImp.length} processos`);
  const byMonth = S.period === 'year', keys = [];
  if (byMonth) { const y = t.slice(0, 4); for (let m = 1; m <= +t.slice(5, 7); m++) keys.push(y + '-' + String(m).padStart(2, '0')); }
  else for (let d = from; d <= t; d = dayAdd(d, 1)) keys.push(d);
  const agg = Object.fromEntries(keys.map(x => [x, { PY: 0, SP: 0 }]));
  sales.forEach(s => { const key = byMonth ? s.data.slice(0, 7) : s.data; if (agg[key]) agg[key][s.loja] += saleIn(s, D) || 0; });
  $('#chartTitle').textContent = byMonth ? 'Vendas por mês' : 'Vendas por dia';
  $('#chart').innerHTML = stackChart(keys.map(x => ({ k: x, a: agg[x].PY, b: agg[x].SP })), byMonth);
  const pm = {}; sales.forEach(s => { const f = (saleIn(s, D) || 0) / (s.total || 1); (s.itens || []).forEach(i => { const key = i.pid || ('a:' + i.nome); pm[key] = pm[key] || { nome: i.nome, q: 0, v: 0, PY: 0, SP: 0 }; const v = i.qtd * i.preco * f; pm[key].q += i.qtd; pm[key].v += v; pm[key][s.loja] += v; }); });
  bars($('#topProd'), Object.values(pm).sort((a, b) => b.v - a.v).slice(0, 8).map(p => ({ label: `${esc(p.nome)} <span class="hint">· ${p.q} un.</span>`, v: p.v, text: fmD(p.v), parts: [{ v: p.PY, c: 'var(--py)' }, { v: p.SP, c: 'var(--sp)' }] })));
  const sm = {}; sales.forEach(s => { const key = s.vendedorId; sm[key] = sm[key] || { nome: s.vendedorNome, n: 0, v: 0, PY: 0, SP: 0 }; const v = saleIn(s, D) || 0; sm[key].n++; sm[key].v += v; sm[key][s.loja] += v; });
  bars($('#topSeller'), Object.values(sm).sort((a, b) => b.v - a.v).map(p => ({ label: `${esc(p.nome)} <span class="hint">· ${p.n} vendas</span>`, v: p.v, text: fmD(p.v), parts: [{ v: p.PY, c: 'var(--py)' }, { v: p.SP, c: 'var(--sp)' }] })));
  const ym = {}; sales.forEach(s => { ym[s.pagamento] = (ym[s.pagamento] || 0) + (saleIn(s, D) || 0); });
  bars($('#payMix'), Object.entries(ym).sort((a, b) => b[1] - a[1]).map(([n, v]) => ({ label: esc(n), v, text: `${fmD(v)} · ${tot ? Math.round(v / tot * 100) : 0}%` })), 'var(--accent)');
  const exp = S.products.flatMap(p => lotsOf(p).filter(x => x.validade && daysTo(x.validade) <= 90).map(x => ({ ...x, nome: p.nome }))).sort((a, b) => a.validade < b.validade ? -1 : 1).slice(0, 12);
  $('#expiring').innerHTML = exp.length ? `<table><thead><tr><th>Produto</th><th>Lote</th><th>Validade</th><th class="r">Estoque</th></tr></thead><tbody>${exp.map(x => `<tr><td>${esc(x.nome)}</td><td class="num">${esc(x.lote || '—')}</td><td style="white-space:nowrap">${valPill(x.validade)}</td><td class="r num">${x.qtd}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum produto em estoque vencido ou vencendo nos próximos 90 dias.</div>';
  const low = S.products.filter(p => stockOf(p, 'PY') <= 3 || stockOf(p, 'SP') <= 3).slice(0, 12);
  $('#lowStock').innerHTML = low.length ? `<table><thead><tr><th>Produto</th><th class="r">PY</th><th class="r">BR</th></tr></thead><tbody>${low.map(p => `<tr><td>${esc(p.nome)}</td>${['PY', 'SP'].map(l => `<td class="r"><span class="pill ${stockOf(p, l) <= 0 ? 'bad' : stockOf(p, l) <= 3 ? 'warn' : ''} num">${stockOf(p, l)}</span></td>`).join('')}</tr>`).join('')}</tbody></table>` : `<div class="empty">${S.products.length ? 'Nenhum produto com 3 unidades ou menos.' : 'Cadastre produtos em Produtos.'}</div>`;
  $('#dashImp').innerHTML = openImp.length ? `<table><thead><tr><th>Referência</th><th>Situação</th><th>Chegada</th><th class="r">Custo total</th></tr></thead><tbody>${openImp.slice(0, 8).map(i => `<tr><td>${esc(i.ref || '—')}</td><td>${esc(i.status)}</td><td class="num">${i.eta ? fDate(i.eta) : '—'}${i.eta && i.eta < today() ? ' <span class="pill bad">atrasada</span>' : ''}</td><td class="r num">${fm(impCalc(i).total, 'USD')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhuma importação em andamento.</div>';
  const last = S.sales.slice(0, 10);
  $('#lastSales').innerHTML = last.length ? `<table>${saleHead({ date: 1, loja: 1 })}<tbody>${last.map(s => saleRow(s, { date: 1, loja: 1 })).join('')}</tbody></table>` : '<div class="empty">As vendas registradas nas abas Paraguay e São Paulo aparecem aqui em poucos segundos, em todos os computadores.</div>';
}
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
function stackChart(rows, byMonth) {
  const W = 800, H = 230, L = 70, R = 8, T = 10, B = 26, iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...rows.map(r => r.a + r.b), 0));
  const bw = iw / rows.length, gap = Math.min(bw * 0.25, 6), sym = S.disp === 'BRL' ? 'R$' : 'US$';
  const short = v => v >= 1e6 ? (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : v >= 1e3 ? (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : v.toLocaleString('pt-BR');
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = max * i / 4, y = T + ih - ih * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${sym} ${short(v)}</text>`; }
  const every = Math.ceil(rows.length / 10), MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  rows.forEach((r, i) => {
    const x = L + i * bw + gap / 2, w = Math.max(bw - gap, 1), ha = r.a / max * ih, hb = r.b / max * ih;
    g += `<g><title>${byMonth ? r.k : fDate(r.k)} · PY ${sym} ${nf2.format(r.a)} · SP ${sym} ${nf2.format(r.b)}</title><rect x="${x}" y="${T + ih - ha}" width="${w}" height="${ha}" fill="var(--py)"/><rect x="${x}" y="${T + ih - ha - hb}" width="${w}" height="${hb}" fill="var(--sp)"/><rect x="${x}" y="${T}" width="${w}" height="${ih}" fill="transparent"/></g>`;
    if (i % every === 0 || rows.length <= 12) g += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${byMonth ? MES[+r.k.slice(5, 7) - 1] : r.k.slice(8, 10) + '/' + r.k.slice(5, 7)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Gráfico de vendas por loja">${g}</svg>`;
}

/* ---------- history ---------- */
['#hLoja', '#hFrom', '#hTo'].forEach(s => $(s).onchange = renderHist);
function histRows() { const l = $('#hLoja').value, f = $('#hFrom').value || '0000', to = $('#hTo').value || '9999'; return S.sales.filter(s => (!l || s.loja === l) && s.data >= f && s.data <= to); }
function renderHist() {
  if (!$('#hFrom').value) { $('#hFrom').value = dayAdd(today(), -29); $('#hTo').value = today(); }
  const rows = histRows(), ok = rows.filter(s => !s.cancelada), tot = c => ok.reduce((a, s) => a + (saleIn(s, c) || 0), 0);
  $('#csvBtn').href = `/api/export/vendas.csv?loja=${encodeURIComponent($('#hLoja').value)}&de=${$('#hFrom').value}&ate=${$('#hTo').value}`;
  $('#hKpis').innerHTML = `<div class="kpi"><span class="lbl">Vendas no filtro</span><span class="v">${ok.length}</span><span class="s">${rows.length - ok.length} canceladas</span></div><div class="kpi"><span class="lbl">Total em dólar</span><span class="v">${fm(tot('USD'), 'USD')}</span><span class="s">câmbio do dia de cada venda</span></div><div class="kpi"><span class="lbl">Total em real</span><span class="v">${fm(tot('BRL'), 'BRL')}</span><span class="s">câmbio do dia de cada venda</span></div>${can('lucro') ? (() => { const pu = ok.reduce((a, s) => a + saleProfit(s, 'USD'), 0), pb = ok.reduce((a, s) => a + saleProfit(s, 'BRL'), 0);
    return `<div class="kpi"><span class="lbl">Lucro no filtro</span><span class="v">${fm(pu, 'USD')}</span><span class="s">${fm(pb, 'BRL')} · margem ${marg(pu, tot('USD'))}</span></div>`; })() : ''}`;
  $('#hTable').innerHTML = rows.length ? `<table>${saleHead({ date: 1, loja: 1 })}<tbody>${rows.slice(0, 500).map(s => saleRow(s, { date: 1, loja: 1 })).join('')}</tbody></table>${rows.length > 500 ? '<div class="hint" style="padding:8px">Mostrando as 500 mais recentes. Use o CSV para ver todas.</div>' : ''}` : '<div class="empty">Nenhuma venda neste filtro.</div>';
}

/* ---------- purchases ---------- */
// the currency select also says how the dollars are paid: "USD|EFECTIVO", "USD|USDT" or "BRL"
const bCurV = () => $('#bCur').value.split('|')[0], bPayV = () => $('#bCur').value.split('|')[1] || '';
$('#bDate').value = today();
// a product <select> that also takes typing: suggestions follow what is typed (name or code) and the arrow
// still opens the whole list; the hidden select keeps the value, so the code around it is unchanged
const SEL_VALUE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
function combo(sel) {
  const box = document.createElement('div'), inp = document.createElement('input'), arrow = document.createElement('button'), sg = document.createElement('div');
  box.className = 'combo'; inp.type = 'text'; inp.autocomplete = 'off'; inp.placeholder = 'Digite o nome ou o código';
  arrow.type = 'button'; arrow.className = 'cb-arrow'; arrow.tabIndex = -1; arrow.setAttribute('aria-label', 'Mostrar todos'); arrow.textContent = '▾';
  sg.className = 'sugg'; sg.hidden = true;
  sel.before(box); box.append(inp, arrow, sg, sel); sel.hidden = true;
  let hits = [], hi = 0;
  const opts = () => [...sel.options].filter(o => o.value);
  const label = () => { const o = sel.selectedOptions[0]; return o && o.value ? o.text : ''; };
  const sync = () => { if (document.activeElement !== inp) inp.value = label(); const o = sel.options[0]; inp.placeholder = o && !o.value && o.text !== 'Selecione…' ? o.text : 'Digite o nome ou o código'; };
  Object.defineProperty(sel, 'value', { get() { return SEL_VALUE.get.call(this); }, set(v) { SEL_VALUE.set.call(this, v); sync(); } });
  new MutationObserver(sync).observe(sel, { childList: true });
  const draw = all => {
    const t = all ? '' : inp.value.trim().toLowerCase(), words = t.split(/\s+/).filter(Boolean), O = opts();
    hits = words.length ? O.filter(o => o.text.toLowerCase().startsWith(t)).concat(O.filter(o => !o.text.toLowerCase().startsWith(t) && words.every(w => o.text.toLowerCase().includes(w)))) : O;
    hi = Math.min(hi, Math.max(hits.length - 1, 0));
    sg.innerHTML = hits.length ? hits.map((o, i) => `<button type="button" data-i="${i}" class="${i === hi ? 'on' : ''}">${esc(o.text)}</button>`).join('') : '<div class="empty">Nenhum produto com esse nome ou código.</div>';
    sg.hidden = false; sg.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pick = i => { const o = hits[i]; if (!o) return; SEL_VALUE.set.call(sel, o.value); inp.value = o.text; sg.hidden = true; sel.dispatchEvent(new Event('change')); };
  inp.oninput = () => { hi = 0; draw(); };
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (sg.hidden) { hi = 0; draw(!inp.value.trim() || inp.value === label()); } else { hi = Math.min(hi + 1, hits.length - 1); draw(inp.value === label()); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!sg.hidden) { hi = Math.max(hi - 1, 0); draw(inp.value === label()); } }
    else if (e.key === 'Enter') { if (!sg.hidden && hits.length) { e.preventDefault(); pick(hi); } }
    else if (e.key === 'Escape') { sg.hidden = true; }
  };
  inp.onfocus = () => inp.select();
  // leaving the field keeps a real choice: typed text that was not picked goes back to the chosen product
  inp.onblur = () => setTimeout(() => { sg.hidden = true; if (!inp.value.trim() && sel.value) { SEL_VALUE.set.call(sel, ''); sel.dispatchEvent(new Event('change')); } inp.value = label(); }, 150);
  arrow.onmousedown = e => e.preventDefault();
  arrow.onclick = () => { if (!sg.hidden) { sg.hidden = true; return; } hi = Math.max(0, opts().findIndex(o => o.value === sel.value)); inp.focus(); draw(true); };
  sg.onmousedown = e => e.preventDefault();
  sg.onclick = e => { const b = e.target.closest('button'); if (b) pick(+b.dataset.i); };
  sync();
}
['#bProd', '#iProd', '#oProd', '#trProd'].forEach(id => combo($(id)));
const productOptions = () => '<option value="">Selecione…</option>' + S.products.map(p => `<option value="${p.id}">${esc((p.codigo ? p.codigo + ' · ' : '') + p.nome)}</option>`).join('');
$('#bProd').onchange = () => { const p = S.products.find(x => x.id === +$('#bProd').value); if (p && +p.custo) $('#bCost').value = bCurV() === 'USD' ? p.custo : (S.rate ? r2(p.custo * S.rate) : ''); };
$('#bAdd').onclick = () => {
  const p = S.products.find(x => x.id === +$('#bProd').value), q = +$('#bQty').value, c = +$('#bCost').value;
  if (!p) return toast('Escolha um produto. Cadastre-o antes em Produtos.', true); if (!(q > 0) || !(c >= 0)) return toast('Informe quantidade e custo.', true);
  const val = $('#bVal').value.trim(); if (val && !monthEnd(val)) return toast('Validade inválida. Use mês e ano, ex.: 05/2027.', true);
  S.buyItems.push({ pid: p.id, nome: p.nome, qtd: q, custo: c, lote: $('#bLote').value.trim(), validade: monthEnd(val), fornecedor: $('#bIFor').value.trim() }); $('#bQty').value = 1; $('#bCost').value = ''; $('#bLote').value = ''; $('#bVal').value = ''; renderBuyItems();
};
$('#bSup').oninput = renderBuyItems; $('#bCur').onchange = renderBuyItems; $('#bLoja').onchange = renderBuyItems; $('#bFrete').oninput = renderBuyItems;
const freteOn = () => $('#bLoja').value === 'SP';
const fretePct = () => freteOn() ? Math.max(0, +$('#bFrete').value || 0) : 0;
function renderBuyItems() {
  const cur = bCurV(), fp = fretePct(), fon = freteOn();
  $('#bFreteBox').hidden = !fon; $('#bCostFH').hidden = !fon;
  $('#bItems').innerHTML = S.buyItems.map((i, k) => `<tr><td>${esc(i.nome)}</td><td class="num">${esc(i.lote || '—')}</td><td class="num">${i.validade ? fVal(i.validade) : '—'}</td><td>${i.fornecedor ? esc(i.fornecedor) : `<span class="hint">${esc($('#bSup').value.trim() || '—')}</span>`}</td><td class="r num">${i.qtd}</td><td class="r num">${fm(i.custo, cur)}</td>${fon ? `<td class="r num"><b>${fm(i.custo * (1 + fp / 100), cur)}</b></td>` : ''}<td class="r num">${fm(i.qtd * i.custo * (1 + fp / 100), cur)}</td><td><button class="x" data-bi="${k}" aria-label="Remover">×</button></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Adicione os produtos desta entrada.</td></tr>';
  const sub = S.buyItems.reduce((a, i) => a + i.qtd * i.custo, 0), fv = sub * fp / 100, t = sub + fv, o = cur === 'USD' ? 'BRL' : 'USD';
  $('#bTotal').textContent = S.buyItems.length ? `${fm(t, cur)}  ·  ${fm(conv(t, cur, o), o)}` : '—';
  $('#bTotalSub').textContent = S.buyItems.length && fon ? `Mercadoria ${fm(sub, cur)} + frete ${fp}% ${fm(fv, cur)}` : '';
}
// digits only, the slash goes in by itself: 082029 -> 08/2029
$('#bVal').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; });
$('#bItems').onclick = e => { const b = e.target.closest('[data-bi]'); if (b) { S.buyItems.splice(+b.dataset.bi, 1); renderBuyItems(); } };
$('#bSave').onclick = async () => {
  if (!S.buyItems.length) return toast('Adicione pelo menos um produto.', true);
  $('#bSave').disabled = true;
  const ok = await act(() => api(S.buyEdit ? '/purchases/' + S.buyEdit : '/purchases', S.buyEdit ? 'PUT' : 'POST', { data: $('#bDate').value, fornecedor: $('#bSup').value, loja: $('#bLoja').value, moeda: bCurV(), pagamento: bPayV(), itens: S.buyItems, fretePct: fretePct(), freteiro: $('#bFreteiro').value }), S.buyEdit ? 'Entrada alterada e estoque corrigido.' : 'Entrada registrada e estoque atualizado.');
  $('#bSave').disabled = false;
  if (ok) { bEditEnd(); if (ok.purchase) askDoc(purchaseDoc(ok.purchase)); }
};
// editing loads an entry back into the form; saving takes its old items out of the stock and puts the new ones in
function bEditStart(p) {
  if (!p || p.cancelada) return;
  S.buyEdit = p.id;
  $('#bSup').value = p.fornecedor || ''; $('#bLoja').value = p.loja; $('#bDate').value = p.data;
  $('#bCur').value = p.moeda === 'USD' ? 'USD|' + (p.pagamento || 'EFECTIVO') : 'BRL';
  $('#bFreteiro').value = p.freteiro || ''; $('#bFrete').value = +p.fretePct || '';
  S.buyItems = (p.itens || []).map(i => ({ pid: i.pid, nome: i.nome, qtd: i.qtd, custo: i.custo, lote: i.lote || '', validade: i.validade || '', fornecedor: i.fornecedor && i.fornecedor !== p.fornecedor ? i.fornecedor : '' }));
  renderBuy(); $('#bTitle').scrollIntoView({ behavior: 'smooth' });
}
function bEditEnd() {
  S.buyEdit = null; S.buyItems = []; $('#bSup').value = ''; $('#bFreteiro').value = ''; $('#bFrete').value = ''; $('#bDate').value = today(); renderBuy();
}
$('#bEditCancel').onclick = bEditEnd;
document.addEventListener('click', e => { const b = e.target.closest('[data-editp]'); if (b) bEditStart(S.purchases.find(p => p.id === +b.dataset.editp)); });
function renderBuy() {
  // the entry being edited may have been cancelled meanwhile on another computer
  if (S.buyEdit && !S.purchases.find(p => p.id === S.buyEdit && !p.cancelada)) { S.buyEdit = null; toast('A entrada em edição foi cancelada.', true); }
  $('#bTitle').textContent = S.buyEdit ? `Editar entrada nº ${S.buyEdit}` : 'Nova entrada';
  $('#bEditCancel').hidden = !S.buyEdit; $('#bSave').textContent = S.buyEdit ? 'Salvar alterações' : 'Registrar entrada';
  const sel = $('#bProd'), v = sel.value; sel.innerHTML = productOptions(); sel.value = v;
  renderBuyItems();
  const L = S.purchases.slice(0, 200);
  $('#buyList').innerHTML = L.length ? `<table><thead><tr><th>Data</th><th>Fornecedor</th><th>Destino</th><th>Itens</th><th>Frete</th><th>Registrado por</th><th class="r">Total</th><th></th></tr></thead><tbody>${L.map(p => { const o = p.moeda === 'USD' ? 'BRL' : 'USD'; return `<tr class="${p.cancelada ? 'cancel' : ''}"><td class="num">${fDate(p.data)}</td><td>${esc(p.fornecedor || '—')}</td><td><span class="pill ${p.loja.toLowerCase()}">${p.loja}</span></td><td class="buyitems">${(p.itens || []).map(i => `<div>${i.qtd}× ${esc(i.nome)}<div class="hint">${[i.lote ? 'lote ' + esc(i.lote) : '', i.validade ? 'val. ' + fVal(i.validade) : '', (i.fornecedor || p.fornecedor) ? esc(i.fornecedor || p.fornecedor) : '', fm(i.custo, p.moeda) + ' un.'].filter(Boolean).join(' · ')}</div></div>`).join('')}</td><td>${p.freteiro || +p.fretePct ? `${esc(p.freteiro || '—')}<div class="hint num">${+p.fretePct || 0}% · ${fm(+p.freteValor || 0, p.moeda)}</div>` : '—'}</td><td>${esc(p.criadoPor)}</td><td class="r num"><b>${fm(p.total, p.moeda)}</b><div class="hint">${p.pagamento ? esc(p.pagamento) + ' · ' : ''}${fm(conv(p.total, p.moeda, o), o)}</div></td><td class="r" style="white-space:nowrap"><button class="btn small" data-printp="${p.id}">Imprimir</button> <button class="btn small" data-wap="${p.id}">WhatsApp</button>${!p.cancelada && can('compras') ? ` <button class="btn small" data-editp="${p.id}">Editar</button>` : ''}${p.cancelada ? ' <span class="pill bad">cancelada</span>' + (can('excluir') ? ` <button class="btn small danger" data-delp2="${p.id}">Excluir</button>` : '') : can('cancelar') ? ` <button class="btn small danger" data-cancelp="${p.id}">Cancelar</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">Nenhuma entrada registrada.</div>';
}

/* ---------- imports ---------- */
const IMP_ST = ['Pedido', 'Em produção', 'Em trânsito', 'Na aduana'];
let editI = null;
$('#iStatus').innerHTML = IMP_ST.map(x => `<option>${x}</option>`).join('');
$('#iDate').value = today();
function impFromForm() {
  return { ref: $('#iRef').value, fornecedor: $('#iSup').value, origem: $('#iOrig').value, data: $('#iDate').value, eta: $('#iEta').value, status: $('#iStatus').value,
    itens: S.impItems, custos: Object.fromEntries(IMP_COST.map(([k, id]) => [k, r2(+$('#' + id).value || 0)])) };
}
function renderImpForm() {
  const c = impCalc(impFromForm());
  $('#iItems').innerHTML = S.impItems.map((i, k) => `<tr><td>${esc(i.nome)}</td><td class="r num">${i.qtd}</td><td class="r num">${fm(i.fob, 'USD')}</td><td class="r num">${fm(i.qtd * i.fob, 'USD')}</td><td class="r num"><b>${fm(i.fob * c.fator, 'USD')}</b></td><td><button class="x" data-ii="${k}" aria-label="Remover">×</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Adicione os produtos desta importação.</td></tr>';
  const t = (l, v, sub) => `<div><span class="lbl">${l}</span><div class="num big">${v}</div>${sub ? `<div class="hint num">${sub}</div>` : ''}</div>`;
  $('#iSum').innerHTML = t('Valor FOB', fm(c.fob, 'USD')) + t('Custos adicionais', fm(c.extra, 'USD'), c.fob ? `+${((c.fator - 1) * 100).toFixed(1)}% sobre FOB` : '') + t('Custo total', fm(c.total, 'USD'), S.rate ? fm(c.total * S.rate, 'BRL') : '');
}
IMP_COST.forEach(([, id]) => $('#' + id).oninput = renderImpForm);
$('#iProd').onchange = () => { const p = S.products.find(x => x.id === +$('#iProd').value); if (p && +p.custo) $('#iFob').value = p.custo; };
$('#iAdd').onclick = () => {
  const p = S.products.find(x => x.id === +$('#iProd').value), q = +$('#iQty').value, f = +$('#iFob').value;
  if (!p) return toast('Escolha um produto. Cadastre-o antes em Produtos.', true); if (!(q > 0) || !(f >= 0)) return toast('Informe quantidade e custo FOB.', true);
  S.impItems.push({ pid: p.id, nome: p.nome, qtd: q, fob: f }); $('#iQty').value = 1; $('#iFob').value = ''; renderImpForm();
};
$('#iItems').onclick = e => { const b = e.target.closest('[data-ii]'); if (b) { S.impItems.splice(+b.dataset.ii, 1); renderImpForm(); } };
function fillI(imp) {
  editI = imp?.id || null; $('#iFormTitle').textContent = imp ? 'Editar importação' : 'Nova importação'; $('#iCancel').hidden = !imp;
  $('#iRef').value = imp?.ref || ''; $('#iSup').value = imp?.fornecedor || ''; $('#iOrig').value = imp?.origem || ''; $('#iDate').value = imp?.data || today(); $('#iEta').value = imp?.eta || ''; $('#iStatus').value = imp?.status || 'Pedido';
  IMP_COST.forEach(([k, id]) => $('#' + id).value = imp?.custos?.[k] || ''); S.impItems = imp ? (imp.itens || []).map(i => ({ ...i })) : []; renderImpForm();
}
$('#iCancel').onclick = () => fillI(null);
$('#iSave').onclick = async () => {
  if (!S.impItems.length) return toast('Adicione pelo menos um produto.', true);
  $('#iSave').disabled = true;
  const ok = await act(() => editI ? api('/imports/' + editI, 'PUT', impFromForm()) : api('/imports', 'POST', impFromForm()), 'Importação salva.');
  $('#iSave').disabled = false; if (ok) fillI(null);
};
document.addEventListener('change', e => { const sel = e.target.closest('[data-ist]'); if (sel) act(() => api(`/imports/${sel.dataset.ist}/status`, 'POST', { status: sel.value }), 'Situação atualizada: ' + sel.value); });
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-editi]'); if (ed) { fillI(S.imports.find(i => i.id === +ed.dataset.editi)); $('#iFormCard').scrollIntoView({ behavior: 'smooth' }); return; }
  const rc = e.target.closest('[data-recv]'); if (!rc) return;
  if (!armed(rc, 'Confirmar entrada', 'Dar entrada no estoque')) return;
  rc.disabled = true; await act(() => api(`/imports/${rc.dataset.recv}/receive`, 'POST', {}), 'Importação recebida. Estoque do Paraguay atualizado.');
});
function renderImp() {
  const sel = $('#iProd'), v = sel.value; sel.innerHTML = productOptions(); sel.value = v;
  renderImpForm();
  const open = S.imports.filter(i => !i.recebida && !i.cancelada), y = today().slice(0, 4);
  const recvYear = S.imports.filter(i => i.recebida && !i.cancelada && String(new Date(+i.recebidaEm).getFullYear()) === y);
  const late = open.filter(i => i.eta && i.eta < today()), sum = a => a.reduce((s, i) => s + impCalc(i).total, 0);
  $('#iKpis').innerHTML = `<div class="kpi py"><span class="lbl">Em andamento</span><span class="v">${fm(sum(open), 'USD')}</span><span class="s">${open.length} processos</span></div>`
    + IMP_ST.slice(2).map(st => { const a = open.filter(i => i.status === st); return `<div class="kpi"><span class="lbl">${st}</span><span class="v">${a.length}</span><span class="s">${fm(sum(a), 'USD')}</span></div>`; }).join('')
    + `<div class="kpi"><span class="lbl">Recebidas em ${y}</span><span class="v">${fm(sum(recvYear), 'USD')}</span><span class="s">${recvYear.length} processos</span></div>`
    + `<div class="kpi"><span class="lbl">Atrasadas</span><span class="v" style="color:${late.length ? 'var(--bad)' : 'inherit'}">${late.length}</span><span class="s">previsão vencida</span></div>`;
  const stPill = i => i.cancelada ? '<span class="pill bad">Cancelada</span>' : i.recebida ? '<span class="pill sp">Recebida</span>' : `<select data-ist="${i.id}" style="width:auto;padding:4px 8px" aria-label="Situação">${IMP_ST.map(x => `<option ${x === i.status ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  $('#impList').innerHTML = S.imports.length ? `<table><thead><tr><th>Referência</th><th>Fornecedor</th><th>Pedido</th><th>Chegada</th><th>Situação</th><th>Itens</th><th class="r">FOB</th><th class="r">Custo total</th><th></th></tr></thead><tbody>${S.imports.map(i => {
    const c = impCalc(i), atras = !i.recebida && !i.cancelada && i.eta && i.eta < today();
    return `<tr class="${i.cancelada ? 'cancel' : ''}"><td><b>${esc(i.ref || '—')}</b></td><td>${esc(i.fornecedor || '—')}${i.origem ? `<div class="hint">${esc(i.origem)}</div>` : ''}</td><td class="num">${fDate(i.data)}</td>
    <td class="num">${i.recebida ? fDate(new Date(+i.recebidaEm).toLocaleDateString('sv-SE')) : (i.eta ? fDate(i.eta) : '—')}${atras ? ' <span class="pill bad">atrasada</span>' : ''}</td>
    <td>${stPill(i)}</td><td>${itemLines((i.itens || []).map(x => ({ ...x, nome: x.nome || S.products.find(p => p.id === x.pid)?.nome || '', preco: x.fob })), 'USD')}</td>
    <td class="r num">${fm(c.fob, 'USD')}</td><td class="r num"><b>${fm(c.total, 'USD')}</b>${S.rate ? `<div class="hint">${fm(c.total * S.rate, 'BRL')}</div>` : ''}</td>
    <td class="r" style="white-space:nowrap">${i.cancelada ? (can('excluir') ? `<button class="btn small danger" data-deli="${i.id}">Excluir</button>` : '') : `${i.recebida ? '' : `<button class="btn small" data-editi="${i.id}">Editar</button> <button class="btn small" data-recv="${i.id}">Dar entrada no estoque</button>`}${can('cancelar') ? ` <button class="btn small danger" data-canceli="${i.id}">Cancelar</button>` : ''}`}</td></tr>`;
  }).join('')}</tbody></table>` : '<div class="empty">Nenhuma importação registrada. Use o formulário acima para abrir o primeiro processo.</div>';
}

/* ---------- total stock ---------- */
const FLAG_PY = '<img class="flag-ic" src="/flag-py.svg" alt="Bandeira do Paraguay">';
const FLAG_BR = '<img class="flag-ic" src="/flag-br.svg" alt="Bandeira do Brasil">';
$('#sFilter').oninput = renderStock; $('#sGrupo').onchange = renderStock; $('#sMarca').onchange = renderStock;
const matchP = (p, f) => !f || [p.nome, p.codigo, (p.lotes || []).map(x => x.lote).join(' '), p.grupo, p.marca].some(x => (x || '').toLowerCase().includes(f));
/* ---------- groups and brands ---------- */
const SEM_G = 'Sem grupo', SEM_M = 'Sem marca';
const gOf = p => (p.grupo || '').trim() || SEM_G, mOf = p => (p.marca || '').trim() || SEM_M;
const uniq = (fn) => [...new Set(S.products.map(fn))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
// fills the group/brand selects of a toolbar, keeping the current choice
function fillGM(gSel, mSel) {
  [[gSel, gOf, 'Todos os grupos'], [mSel, mOf, 'Todas as marcas']].forEach(([el, fn, all]) => {
    if (!el || document.activeElement === el) return;
    const v = el.value; el.innerHTML = `<option value="">${all}</option>` + uniq(fn).map(x => `<option>${esc(x)}</option>`).join(''); el.value = uniq(fn).includes(v) ? v : '';
  });
}
const gmMatch = (p, gSel, mSel) => (!gSel || !gSel.value || gOf(p) === gSel.value) && (!mSel || !mSel.value || mOf(p) === mSel.value);
function fillDatalists() {
  $('#dlFrt').innerHTML = [...new Set([...S.transfers, ...S.purchases].map(x => (x.freteiro || '').trim()).filter(Boolean))].slice(0, 80).map(n => `<option value="${esc(n)}">`).join('');
  $('#dlCli').innerHTML = (S.customers || []).map(c => `<option value="${esc(c.nome)}">${esc([c.telefone, c.cidade].filter(Boolean).join(' · '))}</option>`).join('');
  const fs = [...new Set(S.purchases.flatMap(p => [p.fornecedor, ...(p.itens || []).map(i => i.fornecedor)]).concat(S.products.flatMap(p => (p.lotes || []).map(x => x.fornecedor))).map(x => (x || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  $('#dlFor').innerHTML = fs.map(x => `<option value="${esc(x)}">`).join('');
  $('#dlGrupo').innerHTML = uniq(p => (p.grupo || '').trim()).filter(Boolean).map(x => `<option value="${esc(x)}">`).join('');
  $('#dlMarca').innerHTML = uniq(p => (p.marca || '').trim()).filter(Boolean).map(x => `<option value="${esc(x)}">`).join('');
}
// table rows split by group, with a heading row per group
function groupedRows(L, cols, rowFn, subFn) {
  const by = {}; L.forEach(p => (by[gOf(p)] = by[gOf(p)] || []).push(p));
  return Object.keys(by).sort((a, b) => a === SEM_G ? 1 : b === SEM_G ? -1 : a.localeCompare(b, 'pt-BR'))
    .map(g => `<tr class="grp-row"><td colspan="${cols}"><b>${esc(g)}</b> <span class="hint">· ${by[g].length} produtos${subFn ? ' · ' + subFn(by[g]) : ''}</span></td></tr>` + by[g].map(rowFn).join('')).join('');
}
function renderStock() {
  const tot = l => S.products.reduce((a, p) => a + Math.max(0, stockOf(p, l)), 0);
  const val = l => S.products.reduce((a, p) => a + Math.max(0, stockOf(p, l)) * costOf(p, l), 0);
  const py = tot('PY'), br = tot('SP'), all = py + br, nf0 = n => n.toLocaleString('pt-BR');
  const k = (cls, head, v, sub) => `<div class="kpi big ${cls}"><span class="lbl hd">${head}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#sKpis').innerHTML = k('', 'Estoque total', nf0(all), `${S.products.length} produtos · custo ${fm(val('PY') + val('SP'), 'USD')}`)
    + k('py', FLAG_PY + 'Estoque PY', nf0(py), `${all ? Math.round(py / all * 100) : 0}% do total · custo ${fm(val('PY'), 'USD')}`)
    + k('sp', FLAG_BR + 'Estoque BR', nf0(br), `${all ? Math.round(br / all * 100) : 0}% do total · custo ${fm(val('SP'), 'USD')}`);
  fillGM($('#sGrupo'), $('#sMarca'));
  const f = $('#sFilter').value.trim().toLowerCase(), L = S.products.filter(p => matchP(p, f) && gmMatch(p, $('#sGrupo'), $('#sMarca')));
  const cell = n => `<td class="r"><span class="pill num ${n <= 0 ? 'bad' : n <= 3 ? 'warn' : ''}">${nf0(n)}</span></td>`;
  const sumL = fn => nf0(L.reduce((a, p) => a + fn(p), 0));
  $('#stockList').innerHTML = L.length ? `<table><thead><tr><th>Código</th><th>Produto</th><th>Marca</th><th>Lote</th><th>Validade</th><th>Fornecedor</th><th class="r">Total</th><th class="r"><span class="row" style="justify-content:flex-end;gap:6px">${FLAG_PY}PY</span></th><th class="r"><span class="row" style="justify-content:flex-end;gap:6px">${FLAG_BR}BR</span></th></tr></thead><tbody>${groupedRows(L, 9, p => `<tr><td class="num">${esc(p.codigo || '')}</td><td>${esc(p.nome)}</td><td>${esc(p.marca || '—')}</td>${lotCells(p)}<td class="r num"><b>${nf0(stockOf(p, 'PY') + stockOf(p, 'SP'))}</b></td>${cell(stockOf(p, 'PY'))}${cell(stockOf(p, 'SP'))}</tr>`, a => nf0(a.reduce((x, p) => x + stockOf(p, 'PY') + stockOf(p, 'SP'), 0)) + ' un.')}</tbody><tfoot><tr><td></td><td>Total</td><td></td><td></td><td></td><td></td><td class="r num">${sumL(p => stockOf(p, 'PY') + stockOf(p, 'SP'))}</td><td class="r num">${sumL(p => stockOf(p, 'PY'))}</td><td class="r num">${sumL(p => stockOf(p, 'SP'))}</td></tr></tfoot></table>`
    : `<div class="empty">${S.products.length ? 'Nenhum produto encontrado.' : 'Nenhum produto cadastrado ainda.'}</div>`;
}

/* ---------- price list for WhatsApp ---------- */
// *text* is bold and _text_ italic on WhatsApp
const TAB_KEYS = ['tTitle', 'tStock', 'tCur', 'tCode', 'tVal', 'tQty'];
TAB_KEYS.forEach(id => { const el = $('#' + id), v = ls.get('trw_' + id); if (v != null) { if (el.type === 'checkbox') el.checked = v === '1'; else el.value = v; }
  el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => { ls.set('trw_' + id, el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value); renderTab(); }); });
$('#tFilter').oninput = renderTab;
// the list is built when Carregar lista is clicked; changing which table or currency asks for a new load
['tStock', 'tGrupo', 'tMarca', 'tCur'].forEach(id => $('#' + id).addEventListener('change', () => { S.tabLoaded = false; renderTab(); }));
$('#tLoad').onclick = () => { S.tabLoaded = true; renderTab(); toast('Lista carregada.'); };
const TAB_NAMES = { PY: 'Paraguay', SP: 'São Paulo', any: 'Paraguay e São Paulo', all: '' };
// a product priced only in reais still gets a dollar price from the rate; one with no price at all says "consultar"
const tabPrice = (p, cur) => cur === 'USD' && !(+p.precoUsd) && +p.precoBrl && S.rate ? r2(p.precoBrl / S.rate) : priceFor(p, cur);
function tabText(cur) {
  const st = $('#tStock').value, f = $('#tFilter').value.trim().toLowerCase();
  const qty = p => st === 'PY' || st === 'SP' ? stockOf(p, st) : stockOf(p, 'PY') + stockOf(p, 'SP');
  const L = S.products.filter(p => matchP(p, f) && gmMatch(p, $('#tGrupo'), $('#tMarca')) && (st === 'all' || (st === 'any' ? stockOf(p, 'PY') > 0 || stockOf(p, 'SP') > 0 : stockOf(p, st) > 0)))
    .sort((a, b) => gOf(a).localeCompare(gOf(b), 'pt-BR') || a.nome.localeCompare(b.nome));
  const now = new Date(), title = ($('#tTitle').value.trim() || 'TABELA DE PREÇOS').toUpperCase();
  const sub = [TAB_NAMES[st], $('#tGrupo').value, $('#tMarca').value].filter(Boolean).map(x => x.toUpperCase()).join(' · ');
  const out = [`*${title}${sub ? ' · ' + sub : ''} · ${cur === 'USD' ? 'US$' : 'R$'}*`, `_Atualizada em ${now.toLocaleDateString('pt-BR')} às ${fTime(now)}${S.rate ? ' · Câmbio R$ ' + nNum(S.rate, 4).replace(/0{1,2}$/, '') : ''}_`, ''];
  if (!L.length) out.push('Nenhum produto neste filtro.');
  const groups = L.some(p => p.grupo); let lastG = null;
  L.forEach(p => {
    if (groups && gOf(p) !== lastG) { lastG = gOf(p); out.push((out[out.length - 1] === "" ? "" : "\n") + `*${(lastG === SEM_G ? "Outros" : lastG).toUpperCase()}*`); }
    const fl = firstLot(p, st === 'PY' || st === 'SP' ? st : '');
    const extra = [$('#tVal').checked && fl?.validade ? 'val. ' + fVal(fl.validade) : '', $('#tQty').checked ? qty(p) + ' un.' : ''].filter(Boolean).join(' · ');
    out.push(`▪️ ${$('#tCode').checked && p.codigo ? p.codigo + ' · ' : ''}${p.nome}${extra ? ` (${extra})` : ''} — *${tabPrice(p, cur) > 0 ? nMoney(tabPrice(p, cur), cur) : 'consultar'}*`);
  });
  out.push('', `_${L.length} produtos · valores sujeitos a alteração_`);
  return out.join('\n');
}
function renderTab() {
  if (S.tab !== 'tab') return;
  fillGM($('#tGrupo'), $('#tMarca'));
  const c = $('#tCur').value; $('#tCardUsd').hidden = c === 'BRL'; $('#tCardBrl').hidden = c === 'USD';
  const wait = 'Escolha a tabela e clique em Carregar lista.';
  $('#tUsd').value = S.tabLoaded ? tabText('USD') : wait; $('#tBrl').value = S.tabLoaded ? tabText('BRL') : wait;
  $$('#pane-tab [data-copy]').forEach(b => b.disabled = !S.tabLoaded);
  const np = S.tabLoaded ? (($('#tUsd').value.match(/\*consultar\*/g) || []).length) : 0;
  $('#tNoPrice').hidden = !np; $('#tNoPrice').textContent = `${np} produto${np > 1 ? 's' : ''} desta lista ${np > 1 ? 'estão' : 'está'} sem preço de venda e ${np > 1 ? 'aparecem' : 'aparece'} como "consultar". Cadastre o preço em Produtos › Editar.`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  const t = $('#' + b.dataset.copy);
  try { await navigator.clipboard.writeText(t.value); } catch (err) { t.select(); document.execCommand('copy'); }
  toast('Tabela copiada. Cole no WhatsApp.');
});

/* ---------- customers ---------- */
// the account: a credit is money the customer paid or left in advance, a debit is what the customer owes;
// below zero the customer owes, above zero the customer has credit
const balCell = (usd, brl) => !+usd && !+brl ? '<span class="hint">em dia</span>'
  : `<b class="${usd < 0 ? 'neg' : 'pos'}">${usd < 0 ? 'deve ' : 'crédito '}${fm(Math.abs(usd), 'USD')}</b><div class="hint">${fm(Math.abs(brl), 'BRL')}</div>`;
$('#cFind').oninput = () => renderCli();
function cliForm(c) { $('#cNome').value = c?.nome || ''; $('#cTel').value = c?.telefone || ''; $('#cCid').value = c?.cidade || ''; $('#cObs').value = c?.obs || ''; }
$('#cSave').onclick = async () => {
  const body = { nome: $('#cNome').value, telefone: $('#cTel').value, cidade: $('#cCid').value, obs: $('#cObs').value };
  if (!body.nome.trim()) return toast('Informe o nome do cliente.', true);
  const ok = await act(() => api(S.cliEdit ? '/customers/' + S.cliEdit : '/customers', S.cliEdit ? 'PUT' : 'POST', body), S.cliEdit ? 'Cliente alterado.' : 'Cliente cadastrado.');
  if (ok) { if (S.cliEdit && S.cliView === S.cliEdit) S.cliDataV = null; S.cliEdit = null; cliForm(); renderCli(); }
};
$('#cEditCancel').onclick = () => { S.cliEdit = null; cliForm(); renderCli(); };
async function loadCli(id) {
  try { S.cliData = await api('/customers/' + id); S.cliDataV = S.v; } catch (e) { if (!e.handled) toast(e.message, true); S.cliView = null; S.cliData = null; }
  renderCli();
}
document.addEventListener('click', async e => {
  const v = e.target.closest('[data-cview]'), ed = e.target.closest('[data-cedit]'), off = e.target.closest('[data-coff]');
  // Ficha opens the customer card; clicking it again on the same customer closes it
  if (v) {
    S.moveEdit = null;
    if (S.cliView === +v.dataset.cview) { S.cliView = null; S.cliData = null; $('#cDetail').hidden = true; $('#cDetail').innerHTML = ''; renderCli(); return; }
    S.cliView = +v.dataset.cview; S.cliData = null; $('#cDetail').hidden = false; $('#cDetail').innerHTML = '<div class="empty">Carregando…</div>'; renderCli(); $('#cDetail').scrollIntoView({ behavior: 'smooth' }); loadCli(S.cliView);
  }
  if (ed) { const c = S.customers.find(x => x.id === +ed.dataset.cedit); S.cliEdit = c?.id || null; cliForm(c); renderCli(); $('#cTitle').scrollIntoView({ behavior: 'smooth' }); }
  if (off) { if (!armed(off, 'Confirmar', 'Desativar cliente')) return; off.disabled = true; if (await act(() => api('/customers/' + off.dataset.coff, 'DELETE', {}), 'Cliente desativado. As vendas dele continuam no histórico.')) { S.cliView = null; S.cliData = null; $('#cDetail').hidden = true; renderCli(); } }
  const cd = e.target.closest('[data-cdel]'); if (cd) { if (!armed(cd, 'Apagar de vez?', 'Excluir cliente')) return; cd.disabled = true; if (await act(() => api(`/customers/${cd.dataset.cdel}/definitivo`, 'DELETE', {}), 'Cliente excluído. As vendas dele continuam no histórico.')) { S.cliView = null; S.cliData = null; S.moveEdit = null; $('#cDetail').hidden = true; renderCli(); } }
  const me = e.target.closest('[data-medit]'); if (me) { S.moveEdit = +me.dataset.medit; renderCliDetail(); $('#mTitle').scrollIntoView({ behavior: 'smooth' }); $('#mVal').focus(); }
  if (e.target.closest('#mEditCancel')) { S.moveEdit = null; renderCliDetail(); }
  const md = e.target.closest('[data-mdel]'); if (md) { if (!armed(md, 'Apagar de vez?', 'Excluir')) return; md.disabled = true; if (S.moveEdit === +md.dataset.mdel) S.moveEdit = null; await act(() => api(`/customer-moves/${md.dataset.mdel}`, 'DELETE', {}), 'Lançamento excluído da conta.'); }
  const mc = e.target.closest('[data-mcancel]'); if (mc) { if (!armed(mc, 'Confirmar', 'Cancelar')) return; mc.disabled = true; await act(() => api(`/customer-moves/${mc.dataset.mcancel}/cancel`, 'POST', {}), 'Lançamento cancelado.'); }
  const sd = e.target.closest('[data-sdeb]'); if (sd) { const x = S.cliData?.sales.find(y => y.id === +sd.dataset.sdeb); if (x) { sd.disabled = true; await act(() => api(`/customers/${S.cliView}/moves`, 'POST', { tipo: 'debito', moeda: x.moeda, valor: +x.total, vendaId: x.id, descricao: `Venda nº ${x.id} a prazo` }), 'Venda lançada no débito do cliente.'); } }
  const sp = e.target.closest('[data-sprint]'); if (sp) printNota(S.cliData?.sales.find(y => y.id === +sp.dataset.sprint));
  if (e.target.closest('#mAdd')) {
    const body = { tipo: $('#mTipo').value, moeda: $('#mCur').value, valor: +$('#mVal').value, descricao: $('#mDesc').value, data: $('#mData').value };
    if (!(body.valor > 0)) return toast('Informe o valor.', true);
    if (S.moveEdit) { const id = S.moveEdit; if (await act(() => api(`/customer-moves/${id}`, 'PUT', body), 'Lançamento alterado.')) S.moveEdit = null; return; }
    if (await act(() => api(`/customers/${S.cliView}/moves`, 'POST', body), body.tipo === 'credito' ? 'Crédito lançado.' : 'Débito lançado.')) { $('#mVal').value = ''; $('#mDesc').value = ''; }
  }
});
function renderCli() {
  const f = $('#cFind').value.trim().toLowerCase();
  const L = S.customers.filter(c => !f || [c.nome, c.telefone, c.cidade].some(x => (x || '').toLowerCase().includes(f)));
  $('#cTitle').textContent = S.cliEdit ? 'Editar cliente' : 'Novo cliente'; $('#cEditCancel').hidden = !S.cliEdit; $('#cSave').textContent = S.cliEdit ? 'Salvar alterações' : 'Cadastrar cliente';
  $('#cList').innerHTML = L.length ? `<table><thead><tr><th>Nome</th><th>Telefone</th><th>Cidade</th><th>Observação</th><th class="r">Saldo</th><th></th></tr></thead><tbody>${L.map(c => `<tr><td><b>${esc(c.nome)}</b></td><td class="num">${esc(c.telefone || '—')}</td><td>${esc(c.cidade || '—')}</td><td class="hint">${esc(c.obs || '')}</td><td class="r num">${balCell(c.saldoUsd, c.saldoBrl)}</td><td class="r" style="white-space:nowrap"><button class="btn small ${S.cliView === c.id ? '' : 'primary'}" data-cview="${c.id}" title="${S.cliView === c.id ? 'Clique para fechar a ficha' : 'Abrir a ficha do cliente'}">${S.cliView === c.id ? 'Fechar ficha' : 'Ficha'}</button> <button class="btn small" data-cedit="${c.id}">Editar</button></td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${S.customers.length ? 'Nenhum cliente nesta busca.' : 'Nenhum cliente cadastrado ainda. Cadastre acima.'}</div>`;
  // the open customer card follows changes made on any computer, but not while something is being typed in it
  if ($('#cDetail').contains(document.activeElement) && document.activeElement.matches('input, select')) return;
  if (S.cliView && S.cliData && S.cliDataV !== S.v) return loadCli(S.cliView);
  if (S.cliView && S.cliData) renderCliDetail();
}
function renderCliDetail() {
  const { customer: c, sales, quotes, moves } = S.cliData, cs = S.customers.find(x => x.id === c.id) || {};
  const ok = sales.filter(x => !x.cancelada), totU = ok.reduce((a, x) => a + (saleIn(x, 'USD') || 0), 0), totB = ok.reduce((a, x) => a + (saleIn(x, 'BRL') || 0), 0);
  const debited = new Set(moves.filter(m => !m.cancelado && m.vendaId).map(m => m.vendaId));
  const em = S.moveEdit && moves.find(m => m.id === S.moveEdit && !m.cancelado); if (!em) S.moveEdit = null;
  const sel = (a, b) => a === b ? ' selected' : '';
  const k = (label, v, sub) => `<div class="kpi"><span class="lbl">${label}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#cDetail').innerHTML = `
    <div class="row between"><h2>${esc(c.nome)}</h2><div class="row" style="gap:8px"><span class="hint">${esc([c.telefone, c.cidade].filter(Boolean).join(' · '))}</span><button class="btn small danger" data-coff="${c.id}">Desativar cliente</button>${can('excluir') ? ` <button class="btn small danger" data-cdel="${c.id}" title="Apaga o cliente e a conta dele de vez; as vendas continuam no histórico">Excluir cliente</button>` : ''}</div></div>
    ${c.obs ? `<p class="hint">${esc(c.obs)}</p>` : ''}
    <div class="kpis" style="margin:12px 0">${k('Saldo da conta', balCell(cs.saldoUsd, cs.saldoBrl), 'créditos menos débitos')}${k('Total comprado', fm(totU, 'USD'), fm(totB, 'BRL'))}${k('Compras', ok.length, ok[0] ? 'última em ' + fDate(ok[0].data) : 'nenhuma ainda')}${k('Orçamentos', quotes.length, quotes.filter(q => q.status === 'aberto').length + ' em aberto')}</div>
    <h3 id="mTitle">${em ? `Editar lançamento de ${fDate(em.data)}` : 'Lançar na conta'}</h3>
    ${em ? `<div class="editbar">Editando um lançamento. O câmbio continua o do dia em que foi lançado (${fRate(em.cotacao)}).</div>` : ''}
    <div class="fields mvform">
      <label class="field"><span class="lbl">Tipo</span><select id="mTipo"><option value="debito">Débito</option><option value="credito"${sel(em?.tipo, 'credito')}>Crédito</option></select></label>
      <label class="field"><span class="lbl">Moeda</span><select id="mCur"><option value="USD">Dólar (US$)</option><option value="BRL"${sel(em?.moeda, 'BRL')}>Real (R$)</option></select></label>
      <label class="field"><span class="lbl">Valor</span><input type="number" id="mVal" min="0" step="0.01" value="${em ? +em.valor : ''}"></label>
      <label class="field"><span class="lbl">Data</span><input type="date" id="mData" value="${em ? String(em.data).slice(0, 10) : today()}"></label>
      <label class="field"><span class="lbl">Descrição</span><input type="text" id="mDesc" maxlength="300" placeholder="Ex.: pagamento via PIX" value="${em ? esc(em.descricao || '') : ''}"></label>
      <div class="field end row" style="gap:6px"><button class="btn primary" id="mAdd">${em ? 'Salvar alteração' : 'Lançar'}</button>${em ? '<button class="btn" id="mEditCancel">Cancelar edição</button>' : ''}</div>
    </div>
    <h3>Conta corrente</h3>
    <div class="tablewrap">${moves.length ? `<table><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th class="r">Valor</th><th>Lançado por</th><th></th></tr></thead><tbody>${moves.map(m => `<tr class="${m.cancelado ? 'cancel' : ''}"><td class="num">${fDate(m.data)}</td><td>${m.tipo === 'credito' ? '<span class="pill ok">crédito</span>' : '<span class="pill bad">débito</span>'}</td><td>${esc(m.descricao || '—')}${m.vendaId ? ` <span class="hint">venda nº ${m.vendaId}</span>` : ''}</td><td class="r num"><b class="${m.tipo === 'credito' ? 'pos' : 'neg'}">${m.tipo === 'credito' ? '+' : '−'} ${fm(+m.valor, m.moeda)}</b><div class="hint">câmbio ${fRate(m.cotacao)}</div></td><td>${esc(m.criadoPor)}</td><td class="r" style="white-space:nowrap">${m.cancelado ? '<span class="pill bad">cancelado</span>' : `<button class="btn small" data-medit="${m.id}">Editar</button> <button class="btn small danger" data-mcancel="${m.id}">Cancelar</button>`}${can('excluir') ? ` <button class="btn small danger" data-mdel="${m.id}" title="Apaga o lançamento de vez">Excluir</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum crédito ou débito lançado.</div>'}</div>
    <h3>Compras</h3>
    <div class="tablewrap">${sales.length ? `<table><thead><tr><th>Data</th><th>Loja</th><th>Itens</th><th>Pagamento</th><th class="r">Valor</th>${can('lucro') ? '<th class="r">Lucro</th>' : ''}<th></th></tr></thead><tbody>${sales.map(x => { const o = x.moeda === 'USD' ? 'BRL' : 'USD';
      return `<tr class="${x.cancelada ? 'cancel' : ''}"><td class="num">${fDate(x.data)}<div class="hint">nº ${x.id}</div></td><td><span class="pill ${x.loja.toLowerCase()}">${x.loja}</span></td><td style="min-width:260px">${itemLines(x.itens, x.moeda, can('lucro') ? itemProfit(x) : null)}</td><td>${esc(x.pagamento)}</td><td class="r num"><b>${fm(x.total, x.moeda)}</b><div class="hint">${fm(saleIn(x, o), o)}</div></td>${can('lucro') ? profitCell(x) : ''}
        <td class="r" style="white-space:nowrap"><button class="btn small" data-sprint="${x.id}">Imprimir</button>${x.cancelada ? ' <span class="pill bad">cancelada</span>' : debited.has(x.id) ? ' <span class="pill">no débito</span>' : ` <button class="btn small" data-sdeb="${x.id}" title="Lança o valor desta venda como débito do cliente">Lançar no débito</button>`}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">Nenhuma compra registrada com o nome deste cliente.</div>'}</div>
    ${quotes.length ? `<h3>Orçamentos</h3><div class="tablewrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Itens</th><th>Situação</th><th class="r">Total</th></tr></thead><tbody>${quotes.map(q => `<tr class="${q.status === 'cancelado' ? 'cancel' : ''}"><td class="num">${String(q.id).padStart(6, '0')}</td><td class="num">${fDate(q.data)}</td><td>${itemLines(q.itens, q.moeda)}</td><td>${q.status === 'vendido' ? '<span class="pill ok">virou venda</span>' : q.status === 'cancelado' ? '<span class="pill bad">cancelado</span>' : '<span class="pill">em aberto</span>'}</td><td class="r num">${fm(q.total, q.moeda)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

/* ---------- negócios / fornecedores ---------- */
// one simple sheet per supplier: goods taken on credit raise what we owe, payments (money or goods) lower it.
// Each move keeps the rate of its own day, so the converted balance does not move with the dollar.
const FTIPOS = { compra: 'Mercadoria a crédito', debito: 'Débito', pix: 'Pagamento PIX / Transf.', usdt: 'Pagamento USDT', efetivo: 'Pagamento EFETIVO', mercadoria: 'Pagamento em mercadoria', credito: 'Crédito' };
// what raises the debt with the supplier; everything else lowers it
const fDebt = t => t === 'compra' || t === 'debito';
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const mvUsd = m => m.moeda === 'USD' ? +m.valor : +m.valor / (+m.cotacao || 1);
const mvBrl = m => m.moeda === 'BRL' ? +m.valor : +m.valor * (+m.cotacao || 0);
const owe = (usd, brl) => Math.abs(usd) < .005 ? '<span class="hint">quitado</span>'
  : `<b class="${usd > 0 ? 'neg' : 'pos'}">${usd > 0 ? 'a pagar ' : 'crédito '}${fm(Math.abs(usd), 'USD')}</b>`;
$('#fFind').oninput = () => renderForn();
function fornForm(f) { $('#fNome').value = f?.nome || ''; $('#fTel').value = f?.telefone || ''; $('#fObs').value = f?.obs || ''; }
$('#fSave').onclick = async () => {
  const body = { nome: $('#fNome').value, telefone: $('#fTel').value, obs: $('#fObs').value };
  if (!body.nome.trim()) return toast('Informe o nome do fornecedor.', true);
  const ok = await act(() => api(S.fornEdit ? '/suppliers/' + S.fornEdit : '/suppliers', S.fornEdit ? 'PUT' : 'POST', body), S.fornEdit ? 'Fornecedor alterado.' : 'Fornecedor cadastrado.');
  if (ok) { if (S.fornEdit && S.fornView === S.fornEdit) S.fornDataV = null; S.fornEdit = null; fornForm(); renderForn(); }
};
$('#fEditCancel').onclick = () => { S.fornEdit = null; fornForm(); renderForn(); };
async function loadForn(id) {
  try { S.fornData = await api('/suppliers/' + id); S.fornDataV = S.v; } catch (e) { if (!e.handled) toast(e.message, true); S.fornView = null; S.fornData = null; }
  renderForn();
}
const closeForn = () => { S.fornView = null; S.fornData = null; S.fmEdit = null; $('#fDetail').hidden = true; $('#fDetail').innerHTML = ''; };
document.addEventListener('click', async e => {
  const v = e.target.closest('[data-fview]');
  if (v) {
    S.fmEdit = null;
    if (S.fornView === +v.dataset.fview) { closeForn(); renderForn(); return; }
    S.fornView = +v.dataset.fview; S.fornData = null; $('#fDetail').hidden = false; $('#fDetail').innerHTML = '<div class="empty">Carregando…</div>'; renderForn(); $('#fDetail').scrollIntoView({ behavior: 'smooth' }); loadForn(S.fornView);
  }
  const ed = e.target.closest('[data-fedit]'); if (ed) { const f = S.suppliers.find(x => x.id === +ed.dataset.fedit); S.fornEdit = f?.id || null; fornForm(f); renderForn(); $('#fTitle').scrollIntoView({ behavior: 'smooth' }); }
  const off = e.target.closest('[data-foff]'); if (off) { if (!armed(off, 'Confirmar', 'Desativar fornecedor')) return; off.disabled = true; if (await act(() => api('/suppliers/' + off.dataset.foff, 'DELETE', {}), 'Fornecedor desativado.')) { closeForn(); renderForn(); } }
  const fd = e.target.closest('[data-fdel]'); if (fd) { if (!armed(fd, 'Apagar de vez?', 'Excluir fornecedor')) return; fd.disabled = true; if (await act(() => api(`/suppliers/${fd.dataset.fdel}/definitivo`, 'DELETE', {}), 'Fornecedor e lançamentos excluídos.')) { closeForn(); renderForn(); } }
  const me = e.target.closest('[data-fmedit]'); if (me) { S.fmEdit = +me.dataset.fmedit; renderFornDetail(); $('#fmTitle').scrollIntoView({ behavior: 'smooth' }); $('#fmVal').focus(); }
  if (e.target.closest('#fmEditCancel')) { S.fmEdit = null; renderFornDetail(); }
  const mc = e.target.closest('[data-fmcancel]'); if (mc) { if (!armed(mc, 'Confirmar', 'Cancelar')) return; mc.disabled = true; await act(() => api(`/supplier-moves/${mc.dataset.fmcancel}/cancel`, 'POST', {}), 'Lançamento cancelado.'); }
  const md = e.target.closest('[data-fmdel]'); if (md) { if (!armed(md, 'Apagar de vez?', 'Excluir')) return; md.disabled = true; if (S.fmEdit === +md.dataset.fmdel) S.fmEdit = null; await act(() => api(`/supplier-moves/${md.dataset.fmdel}`, 'DELETE', {}), 'Lançamento excluído.'); }
  if (e.target.closest('#fmAdd')) {
    const body = { tipo: $('#fmTipo').value, moeda: $('#fmCur').value, valor: +$('#fmVal').value, descricao: $('#fmDesc').value, data: $('#fmData').value };
    if (!(body.valor > 0)) return toast('Informe o valor.', true);
    if (S.fmEdit) { const id = S.fmEdit; if (await act(() => api(`/supplier-moves/${id}`, 'PUT', body), 'Lançamento alterado.')) S.fmEdit = null; return; }
    if (await act(() => api(`/suppliers/${S.fornView}/moves`, 'POST', body), body.tipo === 'compra' ? 'Mercadoria a crédito lançada.' : body.tipo === 'debito' ? 'Débito lançado.' : body.tipo === 'credito' ? 'Crédito lançado.' : 'Pagamento lançado.')) { $('#fmVal').value = ''; $('#fmDesc').value = ''; }
  }
});
function renderForn() {
  const L0 = S.suppliers || [], f = $('#fFind').value.trim().toLowerCase();
  const L = L0.filter(x => !f || [x.nome, x.telefone, x.obs].some(y => (y || '').toLowerCase().includes(f)));
  const k = (label, v, sub) => `<div class="kpi"><span class="lbl">${label}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  const devU = L0.reduce((a, x) => a + Math.max(0, x.saldoUsd), 0), devB = L0.reduce((a, x) => a + Math.max(0, x.saldoBrl), 0);
  $('#fKpis').innerHTML = k('Total a pagar', fm(devU, 'USD'), fm(devB, 'BRL')) + k('Fornecedores com saldo', L0.filter(x => x.saldoUsd > .005).length, plural(L0.length, 'cadastrado', 'cadastrados'))
    + k('Pego a crédito', fm(L0.reduce((a, x) => a + x.compraUsd, 0), 'USD'), 'soma de todos') + k('Já pago', fm(L0.reduce((a, x) => a + x.pagoUsd, 0), 'USD'), 'em valor e em mercadoria');
  // names already typed in purchases are suggested when registering a supplier
  const known = new Set(L0.map(x => x.nome.toLowerCase()));
  $('#dlForn').innerHTML = [...new Set((S.purchases || []).flatMap(p => [p.fornecedor, ...(p.itens || []).map(i => i.fornecedor)]).filter(Boolean).map(x => x.trim()))].filter(x => !known.has(x.toLowerCase())).sort().map(x => `<option value="${esc(x)}">`).join('');
  $('#fTitle').textContent = S.fornEdit ? 'Editar fornecedor' : 'Novo fornecedor'; $('#fEditCancel').hidden = !S.fornEdit; $('#fSave').textContent = S.fornEdit ? 'Salvar alterações' : 'Cadastrar fornecedor';
  $('#fList').innerHTML = L.length ? `<table><thead><tr><th>Fornecedor</th><th>Telefone</th><th class="r">Pego a crédito</th><th class="r">Pago</th><th class="r">Saldo</th><th>Último lançamento</th><th></th></tr></thead><tbody>${L.map(x => `<tr><td><b>${esc(x.nome)}</b>${x.obs ? `<div class="hint">${esc(x.obs)}</div>` : ''}</td><td class="num">${esc(x.telefone || '—')}</td><td class="r num">${fm(x.compraUsd, 'USD')}</td><td class="r num">${fm(x.pagoUsd, 'USD')}</td><td class="r num">${owe(x.saldoUsd, x.saldoBrl)}</td><td class="num">${x.ultimo ? fDate(x.ultimo) : '—'}</td><td class="r" style="white-space:nowrap"><button class="btn small ${S.fornView === x.id ? '' : 'primary'}" data-fview="${x.id}">${S.fornView === x.id ? 'Fechar planilha' : 'Planilha'}</button> <button class="btn small" data-fedit="${x.id}">Editar</button></td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${L0.length ? 'Nenhum fornecedor nesta busca.' : 'Nenhum fornecedor cadastrado ainda. Cadastre acima.'}</div>`;
  // the open sheet follows changes made on any computer, but not while something is being typed in it
  if ($('#fDetail').contains(document.activeElement) && document.activeElement.matches('input, select')) return;
  if (S.fornView && S.fornData && S.fornDataV !== S.v) return loadForn(S.fornView);
  if (S.fornView && S.fornData) renderFornDetail();
}
function renderFornDetail() {
  const { supplier: f, moves } = S.fornData, fs = (S.suppliers || []).find(x => x.id === f.id) || f;
  const em = S.fmEdit && moves.find(m => m.id === S.fmEdit && !m.cancelado); if (!em) S.fmEdit = null;
  const sel = (a, b) => a === b ? ' selected' : '';
  // running balance in date order: what is still owed after each line
  let ru = 0, rb = 0;
  const rows = moves.map(m => { if (!m.cancelado) { const s = fDebt(m.tipo) ? 1 : -1; ru += s * mvUsd(m); rb += s * mvBrl(m); } return { m, ru, rb }; }).reverse();
  const nowM = today().slice(0, 7), live = moves.filter(m => !m.cancelado);
  const k = (label, v, sub) => `<div class="kpi"><span class="lbl">${label}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#fDetail').innerHTML = `
    <div class="row between"><h2>${esc(f.nome)}</h2><div class="row" style="gap:8px"><span class="hint">${esc(f.telefone || '')}</span><button class="btn small danger" data-foff="${f.id}">Desativar fornecedor</button>${can('excluir') ? ` <button class="btn small danger" data-fdel="${f.id}" title="Apaga o fornecedor e todos os lançamentos de vez">Excluir fornecedor</button>` : ''}</div></div>
    <div class="kpis" style="margin:12px 0">${k(fs.saldoUsd > .005 ? 'Saldo a pagar' : fs.saldoUsd < -.005 ? 'Crédito com o fornecedor' : 'Saldo', Math.abs(fs.saldoUsd) < .005 ? 'quitado' : `<span class="${fs.saldoUsd > 0 ? 'neg' : 'pos'}">${fm(Math.abs(fs.saldoUsd), 'USD')}</span>`, Math.abs(fs.saldoUsd) < .005 ? 'nada a pagar' : fm(Math.abs(fs.saldoBrl), 'BRL'))}${k('Pego a crédito', fm(fs.compraUsd, 'USD'), plural(live.filter(m => fDebt(m.tipo)).length, 'lançamento', 'lançamentos'))}${k('Pago', fm(fs.pagoUsd, 'USD'), plural(live.filter(m => !fDebt(m.tipo)).length, 'pagamento', 'pagamentos'))}${k('Pago neste mês', fm(live.filter(m => !fDebt(m.tipo) && String(m.data).slice(0, 7) === nowM).reduce((a, m) => a + mvUsd(m), 0), 'USD'), 'em valor e em mercadoria')}</div>
    <h3 id="fmTitle">${em ? `Editar lançamento de ${fDate(em.data)}` : 'Novo lançamento'}</h3>
    ${em ? `<div class="editbar">Editando um lançamento. O câmbio continua o do dia em que foi lançado (${fRate(em.cotacao)}).</div>` : ''}
    <div class="fields fmform">
      <label class="field"><span class="lbl">Data</span><input type="date" id="fmData" value="${em ? String(em.data).slice(0, 10) : today()}"></label>
      <label class="field"><span class="lbl">Tipo de pagamento</span><select id="fmTipo">${Object.entries(FTIPOS).map(([v, t]) => `<option value="${v}"${sel(em?.tipo || 'compra', v)}>${t}</option>`).join('')}</select></label>
      <label class="field"><span class="lbl">Descrição</span><input type="text" id="fmDesc" maxlength="300" placeholder="Ex.: 10 cx Dipirona, nota 123" value="${em ? esc(em.descricao || '') : ''}"></label>
      <label class="field"><span class="lbl">Moeda</span><select id="fmCur"><option value="USD">Dólar (US$)</option><option value="BRL"${sel(em?.moeda, 'BRL')}>Real (R$)</option></select></label>
      <label class="field"><span class="lbl">Valor</span><input type="number" id="fmVal" min="0" step="0.01" value="${em ? +em.valor : ''}"></label>
      <div class="field end row" style="gap:6px"><button class="btn primary" id="fmAdd">${em ? 'Salvar alteração' : 'Lançar'}</button>${em ? '<button class="btn" id="fmEditCancel">Cancelar edição</button>' : ''}</div>
    </div>
    <h3>Planilha</h3>
    <div class="tablewrap">${moves.length ? `<table class="fsheet"><thead><tr><th>Data</th><th>Tipo de pagamento</th><th>Descrição</th><th class="r">Valor</th><th class="r">Saldo</th><th>Lançado por</th><th></th></tr></thead><tbody>${rows.map(({ m, ru, rb }) => `<tr class="${m.cancelado ? 'cancel' : ''}"><td class="num">${fDate(m.data)}</td><td>${fDebt(m.tipo) ? `<span class="pill bad">${FTIPOS[m.tipo]}</span>` : `<span class="pill ok">${FTIPOS[m.tipo]}</span>`}</td><td>${esc(m.descricao || '—')}</td><td class="r num"><b class="${fDebt(m.tipo) ? 'neg' : 'pos'}">${fDebt(m.tipo) ? '+' : '−'} ${fm(+m.valor, m.moeda)}</b>${m.moeda === 'BRL' ? `<div class="hint">${fm(mvUsd(m), 'USD')} · ${fRate(m.cotacao)}</div>` : ''}</td><td class="r num">${m.cancelado ? '<span class="pill bad">cancelado</span>' : fm(ru, 'USD')}</td><td>${esc(m.criadoPor)}</td><td class="r" style="white-space:nowrap">${m.cancelado ? '' : `<button class="btn small" data-fmedit="${m.id}">Editar</button> <button class="btn small danger" data-fmcancel="${m.id}">Cancelar</button>`}${can('excluir') ? ` <button class="btn small danger" data-fmdel="${m.id}" title="Apaga o lançamento de vez">Excluir</button>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td></td><td>Total</td><td></td><td></td><td class="r num">${owe(fs.saldoUsd, fs.saldoBrl)}</td><td></td><td></td></tr></tfoot></table>` : '<div class="empty">Nenhum lançamento ainda. Lance acima a mercadoria pega a crédito e os pagamentos.</div>'}</div>`;
}

/* ---------- stock per store ---------- */
// cost and price are in dollars and converted at the current rate, so these values follow the dollar
function buildStorePane(l) {
  $('#pane-st' + l).innerHTML = `
  <div class="toolbar"><input type="search" id="sf-${l}" placeholder="Filtrar por nome, código ou lote"><select id="sg-g-${l}" class="gm-sel" aria-label="Grupo"></select><select id="sg-m-${l}" class="gm-sel" aria-label="Marca"></select>
    <div class="seg" id="sv-${l}"><button data-v="com">Com estoque</button><button data-v="todos">Todos</button><button data-v="sem">Sem estoque</button></div></div>
  <div class="kpis" id="sk-${l}"></div>
  <div class="card"><div class="tablewrap" id="sl-${l}"></div></div>`;
  $('#sf-' + l).oninput = () => renderStore(l); $('#sg-g-' + l).onchange = () => renderStore(l); $('#sg-m-' + l).onchange = () => renderStore(l);
  $('#sv-' + l).onclick = e => { const b = e.target.closest('button'); if (b) { S['stView' + l] = b.dataset.v; renderStore(l); } };
}
function renderStore(l) {
  const cur = LOJAS[l].cur, o = cur === 'USD' ? 'BRL' : 'USD', view = S['stView' + l] || 'com', nf0 = n => n.toLocaleString('pt-BR');
  $$(`#sv-${l} button`).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === view));
  const qty = p => stockOf(p, l), price = p => priceFor(p, cur), costIn = (p, c) => conv(costOf(p, l), 'USD', c) || 0;
  const withStock = S.products.filter(p => qty(p) > 0);
  const units = withStock.reduce((a, p) => a + qty(p), 0);
  const costUsd = withStock.reduce((a, p) => a + qty(p) * costOf(p, l), 0);
  const saleCur = withStock.reduce((a, p) => a + qty(p) * price(p), 0), saleUsd = conv(saleCur, cur, 'USD') || 0;
  const expiring = withStock.filter(p => lotsOf(p, l).some(x => x.validade && daysTo(x.validade) <= 90)).length, empty = S.products.filter(p => qty(p) <= 0).length;
  const k = (cls, head, v, sub) => `<div class="kpi ${cls}"><span class="lbl">${head}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#sk-' + l).innerHTML =
    k(l.toLowerCase(), (l === 'PY' ? FLAG_PY : FLAG_BR) + ' Unidades em estoque', nf0(units), `${withStock.length} produtos com estoque`)
    + k('', 'Custo do estoque', fm(costUsd, 'USD'), fm(conv(costUsd, 'USD', 'BRL'), 'BRL'))
    + k('', 'Valor de venda', fm(saleCur, cur), fm(conv(saleCur, cur, o), o))
    + k('', 'Lucro potencial', fm(saleUsd - costUsd, 'USD'), saleUsd ? `margem ${Math.round((saleUsd - costUsd) / saleUsd * 100)}%` : 'margem —')
    + k('', 'Atenção', `${expiring} vencendo`, `${empty} produtos sem estoque`);
  fillGM($('#sg-g-' + l), $('#sg-m-' + l));
  const f = $('#sf-' + l).value.trim().toLowerCase();
  const L = S.products.filter(p => matchP(p, f) && gmMatch(p, $('#sg-g-' + l), $('#sg-m-' + l)) && (view === 'todos' || (view === 'com' ? qty(p) > 0 : qty(p) <= 0))).sort((a, b) => qty(b) - qty(a) || a.nome.localeCompare(b.nome));
  const tot = fn => L.reduce((a, p) => a + Math.max(0, qty(p)) * fn(p), 0);
  // a price being typed must not be wiped by a refresh from another computer
  if ($('#sl-' + l).contains(document.activeElement) && document.activeElement.matches('input[data-pr]')) return;
  const own = p => l === 'PY' ? +p.precoUsd || 0 : +p.precoBrl || 0;
  const priceCell = p => can('produtos') ? `<input class="prin num" type="number" min="0" step="0.01" value="${own(p) || ''}" placeholder="${l === 'SP' && price(p) ? nNum(price(p)) : '0,00'}" data-pr="${p.id}" data-l="${l}" aria-label="Preço de venda em ${cur === 'USD' ? 'dólar' : 'reais'}">` : fm(price(p), cur);
  $('#sl-' + l).innerHTML = L.length ? `<table><thead><tr><th>Código</th><th>Produto</th><th>Marca</th><th>Lote</th><th>Validade</th><th>Fornecedor</th><th class="r">Qtd</th><th class="r">Custo un.</th><th class="r">Custo total</th><th class="r">Preço un.</th><th class="r">Valor de venda</th></tr></thead><tbody>${groupedRows(L, 11, p => `<tr><td class="num">${esc(p.codigo || '')}</td><td>${esc(p.nome)}</td><td>${esc(p.marca || '—')}</td>${lotCells(p, l)}
      <td class="r"><span class="pill num ${qty(p) <= 0 ? 'bad' : qty(p) <= 3 ? 'warn' : ''}">${nf0(qty(p))}</span></td>
      <td class="r num">${fm(+p.custo || 0, 'USD')}<div class="hint">${fm(costIn(p, 'BRL'), 'BRL')}</div></td>
      <td class="r num">${fm(Math.max(0, qty(p)) * (+p.custo || 0), 'USD')}</td>
      <td class="r num">${priceCell(p)}<div class="hint">${fm(conv(price(p), cur, o), o)}</div></td>
      <td class="r num"><b>${fm(Math.max(0, qty(p)) * price(p), cur)}</b><div class="hint">${fm(conv(Math.max(0, qty(p)) * price(p), cur, o), o)}</div></td></tr>`, a => nf0(a.reduce((x, p) => x + Math.max(0, qty(p)), 0)) + ' un. · ' + fm(a.reduce((x, p) => x + Math.max(0, qty(p)) * price(p), 0), cur))}</tbody>
      <tfoot><tr><td></td><td>Total</td><td></td><td></td><td></td><td></td><td class="r num">${nf0(L.reduce((a, p) => a + Math.max(0, qty(p)), 0))}</td><td></td><td class="r num">${fm(tot(p => +p.custo || 0), 'USD')}</td><td></td><td class="r num">${fm(tot(price), cur)}</td></tr></tfoot></table>`
    : `<div class="empty">${S.products.length ? 'Nenhum produto neste filtro.' : 'Nenhum produto cadastrado ainda.'}</div>`;
}

// saving a price typed in the stock list: on Enter or when leaving the field
document.addEventListener('change', async e => {
  const i = e.target.closest('input[data-pr]'); if (!i) return;
  const p = S.products.find(x => x.id === +i.dataset.pr), l = i.dataset.l, v = Math.max(0, +i.value || 0);
  if (!p || v === (l === 'PY' ? +p.precoUsd || 0 : +p.precoBrl || 0)) return;
  const ok = await act(() => api(`/products/${p.id}/preco`, 'PUT', { loja: l, valor: v }), `Preço de ${p.nome} salvo.`);
  if (ok) { if (l === 'PY') p.precoUsd = v; else p.precoBrl = v; i.blur(); renderStore(l); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[data-pr]')) e.target.blur(); });

/* ---------- products ---------- */
let editP = null;
$('#pFilter').oninput = renderProd;
function fillP(p) {
  editP = p?.id || null; $('#pFormTitle').textContent = p ? 'Editar produto' : 'Novo produto'; $('#pCancel').hidden = !p;
  $('#pCode').value = p?.codigo || ''; $('#pName').value = p?.nome || ''; $('#pGrupo').value = p?.grupo || ''; $('#pMarca').value = p?.marca || '';
  $('#pCost').value = p?.custo ?? ''; $('#pPriceUsd').value = p?.precoUsd ?? ''; $('#pPriceBrl').value = p?.precoBrl || '';
  $('#pStPY').value = p ? stockOf(p, 'PY') : ''; $('#pStSP').value = p ? stockOf(p, 'SP') : '';
  $('#pDesc').value = p?.descricao || ''; $('#pOculto').checked = !!p?.lojaOculto;
  $('#pCat').innerHTML = (p ? '<option value="">Sem categoria</option>' : '<option value="">Pelo grupo do produto</option>') + (S.shopCats || []).map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join(''); $('#pCat').value = p?.categoriaId || ''; pFoto = null; drawPFoto(p);
  pLots = p ? (p.lotes || []).map(x => ({ loja: x.loja, lote: x.lote, val: fVal(x.validade), qtd: x.qtd, forn: x.fornecedor || '' })) : [];
  $('#pLotsBox').hidden = !p; drawPLots();
}
// product photo for the online shop: reduced in the browser to at most 900 px before it is sent
let pFoto = null; // data URL waiting to be saved, '' to remove the saved one
function drawPFoto(p) {
  const src = pFoto || (pFoto === '' || !p?.foto ? '' : `/loja/foto/${p.id}?v=${p.foto}`);
  $('#pFotoImg').hidden = !src; if (src) $('#pFotoImg').src = src; else $('#pFotoImg').removeAttribute('src');
  $('#pFotoPh').hidden = !!src; $('#pFotoRm').hidden = !src;
}
$('#pFoto').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); });
    const k = Math.min(1, 900 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(img.src);
    pFoto = cv.toDataURL('image/jpeg', 0.86); drawPFoto(S.products.find(p => p.id === editP));
  } catch (err) { toast('Não foi possível abrir esta imagem.', true); }
};
$('#pFotoRm').onclick = () => { pFoto = ''; drawPFoto(S.products.find(p => p.id === editP)); };
// lot list of the product being edited, to fix the quantities by hand
let pLots = [];
function drawPLots() {
  $('#pLots').innerHTML = pLots.map((x, i) => `<tr><td><select data-pl="${i}" data-k="loja"><option value="PY" ${x.loja === 'PY' ? 'selected' : ''}>Paraguay</option><option value="SP" ${x.loja === 'SP' ? 'selected' : ''}>São Paulo</option></select></td>
    <td><input type="text" data-pl="${i}" data-k="lote" value="${esc(x.lote)}" maxlength="60" autocomplete="off"></td>
    <td><input type="text" data-pl="${i}" data-k="val" value="${esc(x.val)}" inputmode="numeric" maxlength="7" placeholder="08/2029" autocomplete="off"></td>
 <td><input type="text" data-pl="${i}" data-k="forn" value="${esc(x.forn || '')}" maxlength="120" list="dlFor" autocomplete="off"></td>
    <td class="r"><input type="number" data-pl="${i}" data-k="qtd" value="${x.qtd}" min="0" step="1" class="q"></td><td><button class="x" data-plx="${i}" type="button" aria-label="Remover">×</button></td></tr>`).join('')
    || '<tr><td colspan="6" class="empty">Nenhum lote. Todo o estoque deste produto está sem lote.</td></tr>';
}
$('#pLotAdd').onclick = () => { pLots.push({ loja: 'PY', lote: '', val: '', qtd: 0, forn: '' }); drawPLots(); $$('#pLots input[data-k="lote"]').pop()?.focus(); };
$('#pLots').addEventListener('input', e => {
  const x = pLots[+e.target.dataset.pl]; if (!x) return;
  if (e.target.dataset.k === 'val') { const d = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; }
  x[e.target.dataset.k] = e.target.dataset.k === 'qtd' ? +e.target.value || 0 : e.target.value;
});
$('#pLots').addEventListener('change', e => { const x = pLots[+e.target.dataset.pl]; if (x && e.target.dataset.k === 'loja') x.loja = e.target.value; });
$('#pLots').addEventListener('click', e => { const b = e.target.closest('[data-plx]'); if (b) { pLots.splice(+b.dataset.plx, 1); drawPLots(); } });
$('#pCancel').onclick = () => fillP(null);
$('#pSave').onclick = async () => {
  if (!$('#pName').value.trim()) return toast('Informe o nome do produto.', true);
  const doc = { codigo: $('#pCode').value, nome: $('#pName').value, grupo: $('#pGrupo').value, marca: $('#pMarca').value, custo: +$('#pCost').value || 0, precoUsd: +$('#pPriceUsd').value || 0, precoBrl: +$('#pPriceBrl').value || 0, estoque: { PY: +$('#pStPY').value || 0, SP: +$('#pStSP').value || 0 }, descricao: $('#pDesc').value, lojaOculto: $('#pOculto').checked };
  if ($('#pCat').value || editP) doc.categoriaId = +$('#pCat').value || null;
  if (editP) {
    const badV = pLots.find(x => x.val.trim() && !monthEnd(x.val));
    if (badV) return toast('Validade de lote inválida. Use mês e ano, ex.: 08/2029.', true);
    doc.lotes = pLots.filter(x => x.qtd > 0 && (x.lote.trim() || x.val.trim())).map(x => ({ loja: x.loja, lote: x.lote.trim(), validade: monthEnd(x.val), qtd: x.qtd, fornecedor: (x.forn || '').trim() }));
  }
  const foto = pFoto;
  if (await act(async () => {
    const r = editP ? await api('/products/' + editP, 'PUT', doc) : await api('/products', 'POST', doc), id = editP || r.id;
    if (foto) await api(`/products/${id}/foto`, 'POST', { data: foto }); else if (foto === '') await api(`/products/${id}/foto`, 'DELETE', {});
    return r;
  }, 'Produto salvo.')) fillP(null);
};
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-editp]'); if (ed) { fillP(S.products.find(p => p.id === +ed.dataset.editp)); $('#pFormCard').scrollIntoView({ behavior: 'smooth' }); return; }
  const del = e.target.closest('[data-delp]'); if (!del) return;
  if (!armed(del, 'Confirmar', 'Excluir')) return;
  // with the permanent-deletion permission the product is erased from the database, otherwise it is only hidden
  await act(() => api('/products/' + del.dataset.delp + (can('excluir') ? '/definitivo' : ''), 'DELETE', {}), 'Produto excluído.');
});
function renderProd() {
  // the code of the most recently registered product, as a hint for the next one
  const last = S.products.filter(p => p.codigo).sort((a, b) => b.id - a.id)[0];
  $('#pCode').placeholder = last ? 'Último: ' + last.codigo : 'ex.: DIP500';
  const f = $('#pFilter').value.trim().toLowerCase(), L = S.products.filter(p => matchP(p, f));
  $('#prodList').innerHTML = L.length ? `<table><thead><tr><th>Código</th><th>Produto</th><th class="r">Custo</th><th class="r">Preço US$</th><th class="r">Preço R$</th><th class="r">Margem</th><th class="r">PY</th><th class="r">BR</th>${can('produtos') ? '<th></th>' : ''}</tr></thead><tbody>${L.map(p => {
    const m = +p.precoUsd ? Math.round((p.precoUsd - (+p.custo || 0)) / p.precoUsd * 100) : null;
    return `<tr><td class="num">${esc(p.codigo || '')}</td><td>${esc(p.nome)}${p.grupo || p.marca ? `<div class="hint">${esc([p.grupo, p.marca].filter(Boolean).join(' · '))}</div>` : ''}</td><td class="r num">${fm(+p.custo || 0, 'USD')}</td><td class="r num">${fm(+p.precoUsd || 0, 'USD')}</td><td class="r num">${fm(priceFor(p, 'BRL'), 'BRL')}${+p.precoBrl ? ' <span class="pill">fixo</span>' : ''}</td><td class="r num">${m == null ? '—' : m + '%'}</td>${['PY', 'SP'].map(l => `<td class="r"><span class="pill num ${stockOf(p, l) <= 0 ? 'bad' : stockOf(p, l) <= 3 ? 'warn' : ''}">${stockOf(p, l)}</span></td>`).join('')}${can('produtos') ? `<td class="r" style="white-space:nowrap"><button class="btn small" data-editp="${p.id}">Editar</button> <button class="btn small danger" data-delp="${p.id}">Excluir</button></td>` : ''}</tr>`;
  }).join('')}</tbody></table>` : `<div class="empty">${S.products.length ? 'Nenhum produto encontrado.' : (can('produtos') ? 'Nenhum produto cadastrado. Use o formulário acima para cadastrar o primeiro.' : 'Nenhum produto cadastrado ainda.')}</div>`;
}

/* ---------- FX ---------- */
$('#rateBtn').onclick = () => { show('fx'); setTimeout(() => { $('#fxIn').focus(); $('#fxIn').select(); }, 30); };
$('#fxIn').onkeydown = e => { if (e.key === 'Enter') $('#fxSave').click(); };
$('#fxSave').onclick = async () => {
  const v = +$('#fxIn').value; if (!(v > 0)) return toast('Informe a cotação, por exemplo 5,42.', true);
  await act(() => api('/cotacao', 'POST', { valor: v }), 'Cotação atualizada. Todos os valores foram recalculados.');
};
$('#fxCfgSave').onclick = async () => {
  const spread = +String($('#fxSpread').value).replace(',', '.') || 0, auto = $('#fxAuto').checked;
  const r = await act(() => api('/cambio/config', 'POST', { spread, auto }));
  if (!r) return;
  if (auto && r.erro) toast('Spread salvo, mas a Binance não respondeu agora. O sistema tenta de novo a cada 5 minutos.', true);
  else toast(auto ? 'Cotação atualizada pela Binance.' : 'Spread salvo. Atualização automática desligada.');
};
const fR = v => v == null ? '—' : 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
function renderFx() {
  const st = S.settings || {};
  if (document.activeElement !== $('#fxIn')) $('#fxIn').value = S.rate || '';
  if (document.activeElement !== $('#fxSpread')) $('#fxSpread').value = st.spread ?? '';
  $('#fxAuto').checked = st.auto !== false;
  $('#fxBin').textContent = fR(st.binance); $('#fxSpreadV').textContent = fR(st.spread || 0); $('#fxRes').textContent = fR(S.rate);
  $('#fxAutoNow').innerHTML = st.auto === false ? '<span class="pill warn">automático desligado</span> a cotação atual foi definida manualmente.'
    : st.binanceErro ? `<span class="pill bad">Binance sem resposta</span> tentando de novo a cada 5 minutos. ${st.binanceEm ? 'Último preço lido às ' + fTime(st.binanceEm) + '.' : ''}`
    : st.binanceEm ? `<span class="pill">automático</span> último preço lido às ${fTime(st.binanceEm)}.` : '';
  $('#fxNow').textContent = S.settings ? `Atual: ${fR(S.rate)} por dólar, definida por ${S.settings.atualizadoPor} em ${new Date(+S.settings.atualizadoEm).toLocaleString('pt-BR')}.` : 'Nenhuma cotação definida ainda.';
  const h = S.historico.slice().sort((a, b) => a.d < b.d ? -1 : 1);
  $('#fxList').innerHTML = h.length ? `<table><thead><tr><th>Data</th><th class="r">US$ 1 em R$</th><th class="r">Variação</th><th>Definida por</th>${can('excluir') ? '<th></th>' : ''}</tr></thead><tbody>${h.slice().reverse().slice(0, 60).map((x, i, a) => { const prev = a[i + 1], d = prev ? (x.v - prev.v) / prev.v * 100 : null; return `<tr><td class="num">${fDate(x.d)}</td><td class="r num">${x.v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td><td class="r num" style="color:${d > 0 ? 'var(--bad)' : d < 0 ? 'var(--good)' : 'var(--muted)'}">${d == null ? '—' : (d > 0 ? '+' : '') + d.toFixed(2) + '%'}</td><td>${esc(x.por)}</td>${can('excluir') ? `<td class="r"><button class="btn small danger" data-delfx="${x.d}">Excluir</button></td>` : ''}</tr>`; }).join('')}</tbody></table>` : '<div class="empty">O histórico começa com a primeira cotação salva.</div>';
  const pts = h.slice(-60);
  if (pts.length < 2) { $('#fxChart').innerHTML = '<div class="empty">O gráfico aparece a partir da segunda cotação.</div>'; return; }
  const W = 600, H = 180, L = 50, R = 10, T = 12, B = 22, mn = Math.min(...pts.map(p => p.v)), mx = Math.max(...pts.map(p => p.v)), pad = (mx - mn || mx * 0.01) * 0.15, lo = mn - pad, hi = mx + pad;
  const X = i => L + i * (W - L - R) / (pts.length - 1), Y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
  let g = ''; for (let i = 0; i <= 3; i++) { const v = lo + (hi - lo) * i / 3; g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(2)}</text>`; }
  const last = pts[pts.length - 1];
  $('#fxChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Variação do dólar">${g}<path d="${line} L${X(pts.length - 1)},${H - B} L${L},${H - B} Z" fill="var(--accent)" opacity=".1"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="${X(pts.length - 1)}" cy="${Y(last.v)}" r="4" fill="var(--accent)"/><text x="${L}" y="${H - 6}">${fDate(pts[0].d)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${fDate(last.d)}</text></svg>`;
}

/* ---------- nota (dot-matrix, 80 columns) ---------- */
// 70 columns at 10 cpi = 7 in: the widest that the Epson prints on its 8,5 in continuous paper without cutting either side
const NW = 70;
const NOTA_F = [['empresa', 'Nome da empresa'], ['documento', 'RUC / CNPJ'], ['endereco', 'Endereço'], ['telefone', 'Telefone'], ['rodape', 'Mensagem no rodapé']];
// plain ASCII prints the same on any dot-matrix code page
const ascii = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '');
const padR = (t, n) => { t = ascii(t); return t.length > n ? t.slice(0, n) : t + ' '.repeat(n - t.length); };
const padL = (t, n) => { t = ascii(t); return t.length > n ? t.slice(0, n) : ' '.repeat(n - t.length) + t; };
const center = t => { t = ascii(t).slice(0, NW); return ' '.repeat(Math.floor((NW - t.length) / 2)) + t; };
const wrap = (t, n) => { const out = []; let line = ''; ascii(t).split(/\s+/).forEach(w => { if ((line + ' ' + w).trim().length > n) { if (line) out.push(line); line = w.slice(0, n); } else line = (line + ' ' + w).trim(); }); if (line) out.push(line); return out; };
const nNum = (v, d = 2) => (+v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const nMoney = (v, cur) => (cur === 'BRL' ? 'R$ ' : 'US$ ') + nNum(v);
// lot and expiry on the note are optional; the choice is remembered on this computer and used by every print and image
const notaLote = () => ls.get('trw_nota_lote') !== '0';
const setNotaLote = on => { ls.set('trw_nota_lote', on ? '1' : '0'); $('#doneLote').checked = $('#waLote').checked = on; };
function notaText(s) {
  const cfg = (S.settings?.nota || {})[s.loja] || {}, L = [], sep = '-'.repeat(NW), dbl = '='.repeat(NW);
  const o = s.moeda === 'USD' ? 'BRL' : 'USD';
  if (cfg.empresa) L.push(center(cfg.empresa.toUpperCase()));
  if (cfg.documento) L.push(center(cfg.documento));
  if (cfg.endereco) wrap(cfg.endereco, NW).forEach(x => L.push(center(x)));
  if (cfg.telefone) L.push(center('Tel.: ' + cfg.telefone));
  L.push(dbl);
  const buy = s.kind === 'compra', orc = s.kind === 'orcamento', env = s.kind === 'envio';
  if (env) L.push(center('NOTA ENVIADA P/ ESTOQUE SAO PAULO'));
  L.push(padR((buy ? 'NOTA DE ENTRADA No ' : orc ? 'ORCAMENTO No ' : env ? 'NOTA DE ENVIO No ' : 'NOTA DE VENDA No ') + String(s.id).padStart(6, '0'), 34) + padL(fDate(s.data) + ' ' + fTime(s.ts), NW - 34));
  L.push(padR(env ? 'Origem: Paraguay > Destino: Sao Paulo' : (buy ? 'Destino: ' : 'Loja: ') + LOJAS[s.loja].nome, 40) + padL((buy || env ? 'Registrado por: ' : 'Vendedor: ') + s.vendedorNome, NW - 40));
  if (s.cliente) L.push(padR((buy ? 'Fornecedor: ' : 'Cliente: ') + s.cliente, NW));
  if (orc && s.validadeOrc) L.push(padR('Valido ate: ' + fDate(s.validadeOrc), NW));
  if (s.cancelada) L.push(center(orc ? '*** ORCAMENTO CANCELADO ***' : env ? '*** ENVIO CANCELADO ***' : '*** VENDA CANCELADA ***'));
  L.push(sep);
  // Qtd(5) Descricao(25) Lote(9) Venc(7) Unit(9) Total(10), one space between columns;
  // without the lot, the description takes the lot and expiry columns and lines of one product at one price join
  const lot = notaLote(), dw = lot ? 25 : 43;
  if (lot) L.push(padL('Qtd', 5) + ' ' + padR('Descricao', 25) + ' ' + padR('Lote', 9) + ' ' + padR('Venc.', 7) + ' ' + padL('Unit.', 9) + ' ' + padL('Total', 10));
  else L.push(padL('Qtd', 5) + ' ' + padR('Descricao', dw) + ' ' + padL('Unit.', 9) + ' ' + padL('Total', 10));
  L.push(sep);
  const itens = lot ? (s.itens || []) : (s.itens || []).reduce((a, i) => { const e = a.find(x => (i.pid ? x.pid === i.pid : x.nome === i.nome) && x.preco === i.preco); if (e) e.qtd += i.qtd; else a.push({ ...i }); return a; }, []);
  if (!lot) itens.forEach(i => { const desc = wrap(i.nome, dw);
    L.push(padL(nNum(i.qtd, i.qtd % 1 ? 2 : 0), 5) + ' ' + padR(desc[0] || '', dw) + ' ' + padL(nNum(i.preco), 9) + ' ' + padL(nNum(i.qtd * i.preco), 10));
    desc.slice(1).forEach(x => L.push(' '.repeat(6) + x)); });
  else itens.forEach(i => {
    const venc = fVal(i.validade);
    const desc = wrap(i.nome, 25);
    L.push(padL(nNum(i.qtd, i.qtd % 1 ? 2 : 0), 5) + ' ' + padR(desc[0] || '', 25) + ' ' + padR(i.lote || '', 9) + ' ' + padR(venc, 7) + ' ' + padL(nNum(i.preco), 9) + ' ' + padL(nNum(i.qtd * i.preco), 10));
    desc.slice(1).forEach(x => L.push(' '.repeat(6) + x));
  });
  L.push(sep);
  const items = (s.itens || []).reduce((a, i) => a + i.qtd, 0);
  if (s.frete) { L.push(padL('Subtotal ' + nMoney(s.subtotal, s.moeda), NW)); L.push(padR(s.frete.freteiro ? 'Freteiro: ' + s.frete.freteiro : '', 34) + padL(`Frete ${nNum(s.frete.pct, 2).replace(/,00$/, '')}% ` + nMoney(s.frete.valor, s.moeda), NW - 34)); }
  // every note shows the same three lines, whatever the store or the currency of the sale
  const rate = +s.cotacao ? nNum(s.cotacao, 4).replace(/0{1,2}$/, '') : '—', vIn = c => saleIn(s, c) == null ? '—' : nMoney(saleIn(s, c), c);
  L.push(padR(`Itens: ${nNum(items, items % 1 ? 2 : 0)}`, 34) + padL('Valor total em US$: ' + vIn('USD'), NW - 34));
  L.push(padR(s.pagamento ? 'Pagamento: ' + s.pagamento : '', 34) + padL('Valor total em R$: ' + vIn('BRL'), NW - 34));
  L.push(padL('Cambio do dia: R$ ' + rate, NW));
  L.push(dbl);
  if (orc && s.obs) wrap('Obs.: ' + s.obs, NW).forEach(x => L.push(x));
  if (!buy && !env) (cfg.rodape ? wrap(cfg.rodape, NW) : ['Obrigado pela preferencia!']).forEach(x => L.push(center(x)));
  L.push(center(buy ? 'Documento interno de entrada de estoque' : env ? 'Documento interno de transferencia de estoque' : orc ? 'Orcamento sujeito a disponibilidade de estoque' : 'Documento sem valor fiscal'));
  return L.join('\n');
}
function printNota(s) {
  if (!s) return;
  const pre = document.createElement('pre'); pre.textContent = notaText(s);
  // the page is exactly one sheet of the continuous form, so the next note starts at the next perforation
  const st = document.createElement('style'), h = +S.settings?.nota?.papel?.altura || 15;
  st.textContent = `@media print{@page{size:8.5in ${h}cm;margin:0}}`;
  $('#printArea').replaceChildren(st, pre);
  setTimeout(() => window.print(), 50);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-print]'); if (b) printNota(S.sales.find(x => x.id === +b.dataset.print)); });
function renderNota() {
  if ($('#notaForm').contains(document.activeElement)) return;
  const n = S.settings?.nota || {};
  if (document.activeElement !== $('#notaAlt')) $('#notaAlt').value = n.papel?.altura || '';
  $('#notaForm').innerHTML = ['PY', 'SP'].map(l => `<div class="nota-loja"><h3><span class="pill ${l.toLowerCase()}">${l}</span> ${LOJAS[l].nome}</h3>${NOTA_F.map(([k, t]) => `<label class="field"><span class="lbl">${t}</span>${k === 'rodape' ? `<textarea data-nl="${l}" data-nk="${k}">${esc(n[l]?.[k] || '')}</textarea>` : `<input type="text" data-nl="${l}" data-nk="${k}" value="${esc(n[l]?.[k] || '')}">`}</label>`).join('')}</div>`).join('');
}
$('#notaSave').onclick = async () => {
  const body = { PY: {}, SP: {} };
  $$('#notaForm [data-nl]').forEach(i => { body[i.dataset.nl][i.dataset.nk] = i.value; });
  body.papel = { altura: +String($('#notaAlt').value).replace(',', '.') || 15 };
  if (await act(() => api('/nota/config', 'POST', body), 'Dados da nota salvos.')) { document.activeElement?.blur(); renderNota(); }
};
$('#notaTest').onclick = () => printNota({ id: 123, loja: 'PY', data: today(), ts: Date.now(), moeda: 'USD', total: 57.5, cotacao: S.rate || 5.4, pagamento: 'EFETIVO', cliente: 'Cliente de teste', vendedorNome: S.me.nome,
  itens: [{ nome: 'Dipirona Sodica 500mg c/ 10 comprimidos', lote: 'L2301', validade: '2027-05-31', qtd: 3, preco: 4.5 }, { nome: 'Amoxicilina 500mg caixa com 21 capsulas', lote: 'AMX99', validade: '2026-12-31', qtd: 2, preco: 22 }] });

/* ---------- nota as image for WhatsApp ---------- */
async function notaImage(s) {
  const fam = '"IBM Plex Mono", "Courier New", monospace';
  try { await Promise.all([document.fonts.load(`15px ${fam}`), document.fonts.load(`600 15px ${fam}`)]); } catch (e) {}
  // same text and layout as the printed note, so both read the same way
  const cfg = (S.settings?.nota || {})[s.loja] || {};
  const lines = notaText(s).split('\n').map((t, i) => ({ t: t.replace(/\s+$/, ''), b: (i === 0 && cfg.empresa) || /NOTA DE (VENDA|ENTRADA|ENVIO)|NOTA ENVIADA|ORCAMENTO No|Valor total em/.test(t), red: /(VENDA|ORCAMENTO|ENVIO) CANCELADO?/.test(t) }));
  const k = 2, fs = 15, pad = 28;
  const cv = document.createElement('canvas'), x = cv.getContext('2d');
  x.font = `${fs}px ${fam}`; const cw = x.measureText('M').width;
  const lh = () => 21;
  const W = Math.ceil(cw * NW + pad * 2), H = lines.reduce((a, l) => a + lh(l), 0) + pad * 2;
  cv.width = W * k; cv.height = H * k; x.scale(k, k);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  let y = pad;
  for (const l of lines) {
    const h = lh(l);
    {
      x.font = `${l.b ? 600 : 400} ${fs}px ${fam}`; x.fillStyle = l.red ? '#b42318' : '#000000'; x.textBaseline = 'middle';
      // draw character by character on the grid so columns stay aligned even with a bold or larger font
      [...l.t].forEach((ch, i) => x.fillText(ch, pad + i * cw, y + h / 2));
    }
    y += h;
  }
  return new Promise(r => cv.toBlob(b => r({ blob: b, url: cv.toDataURL('image/png') }), 'image/png'));
}
const purchaseDoc = p => ({ kind: 'compra', id: p.id, loja: p.loja, data: p.data, ts: p.ts, moeda: p.moeda, total: p.total, cotacao: p.cotacao, pagamento: p.pagamento || '', cliente: p.fornecedor, vendedorNome: p.criadoPor,
  subtotal: p.subtotal, frete: +p.fretePct || p.freteiro ? { pct: +p.fretePct || 0, valor: +p.freteValor || 0, freteiro: p.freteiro } : null, itens: (p.itens || []).map(i => ({ nome: i.nome, lote: i.lote || '', validade: i.validade || '', qtd: i.qtd, preco: i.custo })) });
// after finishing a sale or a purchase the user chooses: print, WhatsApp, or nothing
let doneDoc = null, doneAfter = null;
function askDoc(doc, after) {
  doneDoc = doc; doneAfter = after || null;
  $('#doneTitle').textContent = doc.kind === 'compra' ? 'Entrada registrada' : doc.kind === 'envio' ? 'Nota enviada p/ estoque São Paulo' : doc.kind === 'orcamento' ? 'Orçamento salvo' : 'Venda registrada';
  $('#doneTotal').textContent = fm(doc.total, doc.moeda);
  $('#doneLote').checked = notaLote();
  $('#doneModal').hidden = false; $('#donePrint').focus();
}
function closeDone() { $('#doneModal').hidden = true; const f = doneAfter; doneAfter = null; if (f) setTimeout(f, 30); }
$('#donePrint').onclick = () => { const d = doneDoc; closeDone(); printNota(d); };
$('#doneWa').onclick = () => { const d = doneDoc; $('#doneModal').hidden = true; doneAfter = null; openWa(d); };
$('#doneClose').onclick = closeDone;
$('#doneLote').onchange = e => setNotaLote(e.target.checked);
$('#waLote').onchange = async e => { setNotaLote(e.target.checked); if (waSale) { waPic = await notaImage(waSale); $('#waImg').src = waPic.url; } };
document.addEventListener('keydown', e => {
  if (!$('#doneModal').hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closeDone(); } else if (e.key === '1') { e.preventDefault(); $('#donePrint').click(); } else if (e.key === '2') { e.preventDefault(); $('#doneWa').click(); }
  } else if (!$('#waModal').hidden && e.key === 'Escape') $('#waModal').hidden = true;
});
// turns a local number typed with the customer name into the international form wa.me needs
// a registered customer's phone is used when the name typed in the sale matches
const custOf = name => (S.customers || []).find(c => c.nome.toLowerCase() === String(name || '').trim().toLowerCase());
function intlPhone(t, loja) {
  if (custOf(t)?.telefone) t = custOf(t).telefone;
  let d = String(t || '').replace(/\D/g, '');
  if (d.length < 8) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (loja === 'PY' && d.startsWith('09') && d.length === 10) return '595' + d.slice(1);
  if (loja === 'SP' && !d.startsWith('55') && (d.length === 10 || d.length === 11)) return '55' + d.replace(/^0/, '');
  return d;
}
let waSale = null, waPic = null;
const waName = s => `${s.kind === 'compra' ? 'entrada' : s.kind === 'orcamento' ? 'orcamento' : s.kind === 'envio' ? 'envio-sp' : 'nota'}-${String(s.id).padStart(6, '0')}.png`;
async function openWa(s) {
  if (!s) return;
  waSale = s; $('#waLote').checked = notaLote(); waPic = await notaImage(s);
  $('#waImg').src = waPic.url;
  $('#waPhone').value = s.kind === 'compra' || s.kind === 'envio' ? '' : intlPhone(s.cliente, s.loja);
  const file = new File([waPic.blob], waName(s), { type: 'image/png' });
  $('#waShare').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  $('#waModal').hidden = false; $('#waPhone').focus();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-wa]'); if (b) openWa(S.sales.find(x => x.id === +b.dataset.wa)); });
document.addEventListener('click', e => {
  const pp = e.target.closest('[data-printp]'), wp = e.target.closest('[data-wap]'), p = pp || wp ? S.purchases.find(x => x.id === +(pp || wp).dataset[pp ? 'printp' : 'wap']) : null;
  if (p) (pp ? printNota : openWa)(purchaseDoc(p));
});
$('#waClose').onclick = () => { $('#waModal').hidden = true; };
$('#waDl').onclick = () => { const a = document.createElement('a'); a.href = waPic.url; a.download = waName(waSale); a.click(); };
$('#waShare').onclick = async () => {
  try { await navigator.share({ files: [new File([waPic.blob], waName(waSale), { type: 'image/png' })], title: 'Nota de venda' }); } catch (e) { if (e.name !== 'AbortError') toast('Não foi possível compartilhar. Use "Copiar imagem".', true); }
};
$('#waGo').onclick = async () => {
  let phone = $('#waPhone').value.replace(/\D/g, '');
  if (phone && phone.length < 10) return toast('Informe o número com o código do país, por exemplo 595981123456.', true);
  let copied = false;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': waPic.blob })]); copied = true; } catch (e) {}
  if (!copied) $('#waDl').click();
  window.open('https://wa.me/' + phone, '_blank', 'noopener');
  toast(copied ? 'Imagem copiada. No WhatsApp, cole com Ctrl+V e envie.' : 'A imagem foi baixada. No WhatsApp, anexe o arquivo e envie.');
};

/* ---------- users ---------- */
let editU = null;
$('#uPerms').innerHTML = PERMS.map(([k, t, d]) => `<label><input type="checkbox" value="${k}"><span>${t}<small>${d}</small></span></label>`).join('');
const setPerms = list => $$('#uPerms input').forEach(i => { i.checked = list.includes(i.value); });
const getPerms = () => $$('#uPerms input').filter(i => i.checked).map(i => i.value);
$('#uRole').onchange = () => setPerms(PRESET[$('#uRole').value]);
function fillU(u) {
  editU = u?.id || null; $('#uFormTitle').textContent = u ? 'Editar usuário' : 'Novo usuário'; $('#uCancel').hidden = !u;
  $('#uName').value = u?.nome || ''; $('#uLogin').value = u?.login || ''; $('#uPass').value = ''; $('#uPassLbl').textContent = u ? 'Nova senha (deixe em branco para manter)' : 'Senha (mín. 4 caracteres)';
  $('#uRole').value = u?.papel || 'vendedor'; $('#uTel').value = u?.telefone || '';
  setPerms(u ? u.permissoes || [] : PRESET.vendedor);
}
fillU(null);
$('#uCancel').onclick = () => fillU(null);
$('#uSave').onclick = async () => {
  const doc = { nome: $('#uName').value, login: $('#uLogin').value, senha: $('#uPass').value, papel: $('#uRole').value, permissoes: getPerms(), telefone: $('#uTel').value };
  if (await act(() => editU ? api('/users/' + editU, 'PUT', doc) : api('/users', 'POST', doc), 'Usuário salvo.')) fillU(null);
};
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-editu]'); if (ed) { fillU(S.users.find(o => o.id === +ed.dataset.editu)); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const tg = e.target.closest('[data-toggleu]'); if (tg) await act(() => api(`/users/${tg.dataset.toggleu}/toggle`, 'POST', {}));
});
function permTags(o) {
  const ps = o.permissoes || [];
  if (ps.length === PERMS.length) return '<span class="pill">acesso total</span>';
  if (!ps.length) return '<span class="pill warn">nenhuma</span>';
  return `<div class="perm-tags">${PERMS.filter(p => ps.includes(p[0])).map(p => `<span class="pill ${p[0] === 'vendas_PY' ? 'py' : p[0] === 'vendas_SP' ? 'sp' : ''}">${p[1]}</span>`).join('')}</div>`;
}
function renderUsers() {
  const m0 = today().slice(0, 8) + '01', ms = S.sales.filter(x => !x.cancelada && x.data >= m0);
  $('#userList').innerHTML = `<table><thead><tr><th>Nome</th><th>Usuário</th><th>Função</th><th>Permissões</th><th>Telefone</th><th class="r">Vendas no mês</th><th>Situação</th><th></th></tr></thead><tbody>${S.users.map(o => {
    const mine = ms.filter(x => x.vendedorId === o.id), v = mine.reduce((a, x) => a + (saleUsd(x) || 0), 0);
    return `<tr><td>${esc(o.nome)}${o.id === S.me.id ? ' <span class="pill">você</span>' : ''}</td><td class="num">${esc(o.login)}</td><td>${o.papel === 'supervisor' ? 'Supervisor' : 'Vendedor'}</td><td>${permTags(o)}</td><td class="num">${esc(o.telefone || '—')}</td>
    <td class="r num">${fm(v, 'USD')}<div class="hint">${mine.length} vendas</div>${can('lucro') ? `<div class="hint">lucro ${fm(mine.reduce((a, x) => a + saleProfit(x, 'USD'), 0), 'USD')}</div>` : ''}</td>
    <td>${o.ativo === false ? '<span class="pill bad">inativo</span>' : '<span class="pill">ativo</span>'}</td><td class="r" style="white-space:nowrap"><button class="btn small" data-editu="${o.id}">Editar</button>${o.id !== S.me.id ? ` <button class="btn small" data-toggleu="${o.id}">${o.ativo === false ? 'Reativar' : 'Desativar'}</button>${o.ativo === false && can('excluir') ? ` <button class="btn small danger" data-delu="${o.id}">Excluir</button>` : ''}` : ''}</td></tr>`;
  }).join('')}</tbody></table>`;
}

/* ---------- boot ---------- */
buildSalePane('PY'); buildSalePane('SP'); buildStorePane('PY'); buildStorePane('SP');
$('#setupForm').onsubmit = async e => {
  e.preventDefault(); $('#sErr').hidden = true;
  if ($('#sPass').value !== $('#sPass2').value) { $('#sErr').textContent = 'As senhas não são iguais.'; $('#sErr').hidden = false; return; }
  $('#sGo').disabled = true;
  try { const r = await api('/setup', 'POST', { nome: $('#sNome').value, login: $('#sLogin').value, senha: $('#sPass').value }); $('#setup').hidden = true; await enter(r.user); }
  catch (err) { $('#sErr').textContent = err.message || 'Não foi possível criar.'; $('#sErr').hidden = false; }
  finally { $('#sGo').disabled = false; }
};
/* ---------- quotes ---------- */
const quoteDoc = q => ({ ...q, kind: 'orcamento', pagamento: '', validadeOrc: q.validade, cancelada: q.status === 'cancelado', frete: +q.freteValor || q.freteiro ? { pct: +q.fretePct || 0, valor: +q.freteValor || 0, freteiro: q.freteiro } : null });
const qExpired = q => q.status === 'aberto' && q.validade && q.validade < today();
function oStores() { return ['PY', 'SP'].filter(l => can('vendas_' + l)); }
function oSetLoja() {
  const sel = $('#oLoja'), v = sel.value, st = oStores();
  sel.innerHTML = st.map(l => `<option value="${l}">${LOJAS[l].nome}</option>`).join('');
  if (!st.includes(v)) { sel.value = st[0] || ''; if (sel.value) $('#oCur').value = LOJAS[sel.value].cur; } else sel.value = v;
}
$('#oLoja').onchange = () => { $('#oCur').value = LOJAS[$('#oLoja').value].cur; S.orcItems.forEach(i => { const p = S.products.find(x => x.id === i.pid); if (p) i.preco = priceFor(p, $('#oCur').value); }); renderOrc(); };
$('#oCur').onchange = () => { const cur = $('#oCur').value; S.orcItems.forEach(i => { const p = S.products.find(x => x.id === i.pid); i.preco = p ? priceFor(p, cur) : r2(conv(i.preco, cur === 'USD' ? 'BRL' : 'USD', cur) || 0); }); renderOrc(); };
$('#oProd').onchange = () => { const p = S.products.find(x => x.id === +$('#oProd').value); $('#oPrice').value = p ? priceFor(p, $('#oCur').value) || '' : ''; };
$('#oAdd').onclick = () => {
  const p = S.products.find(x => x.id === +$('#oProd').value), q = +$('#oQty').value, pr = +$('#oPrice').value;
  if (!p) return toast('Escolha um produto.', true);
  if (!(q > 0) || !(pr > 0)) return toast('Informe quantidade e preço.', true);
  const ex = S.orcItems.find(i => i.pid === p.id);
  if (ex) { ex.qtd += q; ex.preco = pr; } else S.orcItems.push({ pid: p.id, nome: p.nome, codigo: p.codigo || '', qtd: q, preco: pr });
  $('#oQty').value = 1; $('#oPrice').value = ''; $('#oProd').value = ''; renderOrc();
};
// the freight is kept as whichever of % or value was typed last; the other one follows the products' subtotal
function oFrete(sub) {
  if (S.orcFreteBy === 'v') { const v = Math.max(0, +$('#oFreteVal').value || 0); if (document.activeElement !== $('#oFretePct')) $('#oFretePct').value = v && sub ? r2(v / sub * 100) : ''; return v; }
  const v = r2(sub * Math.max(0, +$('#oFretePct').value || 0) / 100); if (document.activeElement !== $('#oFreteVal')) $('#oFreteVal').value = v || ''; return v;
}
function oTotals() {
  const cur = $('#oCur').value, o = cur === 'USD' ? 'BRL' : 'USD', sub = S.orcItems.reduce((a, i) => a + i.qtd * i.preco, 0), fr = oFrete(sub), t = sub + fr;
  $('#oTotal').textContent = S.orcItems.length ? fm(t, cur) : '—';
  $('#oTotalSub').textContent = S.orcItems.length ? [fr ? `produtos ${fm(sub, cur)} + frete ${fm(fr, cur)}` : '', S.rate ? '≈ ' + fm(conv(t, cur, o), o) : '', can('lucro') ? expProfit(S.orcItems, $('#oLoja').value, cur).txt : ''].filter(Boolean).join(' · ') : '';
}
$('#oFretePct').oninput = () => { S.orcFreteBy = 'p'; oTotals(); };
$('#oFreteVal').oninput = () => { S.orcFreteBy = 'v'; oTotals(); };
// quantity and price of each item are typed straight into the list; only the subtotal and total redraw, so the field keeps focus
$('#oItems').addEventListener('input', e => {
  const it = S.orcItems[+e.target.dataset.ok]; if (!it) return;
  const v = Math.max(0, +e.target.value || 0); if (e.target.dataset.of === 'q') it.qtd = v; else it.preco = v;
  const sub = e.target.closest('tr').querySelector('.sub'); if (sub) sub.textContent = fm(it.qtd * it.preco, $('#oCur').value);
  oTotals();
});
$('#oItems').onclick = e => { const b = e.target.closest('[data-oi]'); if (b) { S.orcItems.splice(+b.dataset.oi, 1); renderOrc(); } };
$('#oFilter').onchange = () => renderOrc();
$('#oSave').onclick = async () => {
  S.orcItems = S.orcItems.filter(i => i.qtd > 0);
  if (!S.orcItems.length) { renderOrc(); return toast('Adicione pelo menos um produto.', true); }
  if (S.orcItems.some(i => !(i.preco > 0))) return toast('Há produto sem preço. Informe o preço antes de salvar.', true);
  $('#oSave').disabled = true;
  const r = await act(() => api(S.orcEdit ? '/quotes/' + S.orcEdit : '/quotes', S.orcEdit ? 'PUT' : 'POST', { loja: $('#oLoja').value, moeda: $('#oCur').value, cliente: $('#oCli').value, obs: $('#oObs').value, validadeDias: +$('#oDias').value || 7, freteiro: $('#oFreteiro').value, ...(S.orcFreteBy === 'v' ? { freteValor: +$('#oFreteVal').value || 0 } : { fretePct: +$('#oFretePct').value || 0 }), itens: S.orcItems.map(i => ({ pid: i.pid, nome: i.nome, qtd: i.qtd, preco: i.preco })) }));
  $('#oSave').disabled = false;
  if (r) { oEditEnd(); askDoc(quoteDoc(r.quote)); }
};
// "Vender" puts the quote in the cart of its store; the sale then closes the quote
// editing loads an open quote back into the form above; saving keeps its number
function oEditStart(q) {
  if (!q || q.status !== 'aberto') return;
  S.orcEdit = q.id;
  oSetLoja(); $('#oLoja').value = q.loja; $('#oCur').value = q.moeda;
  $('#oCli').value = q.cliente || ''; $('#oObs').value = q.obs || '';
  $('#oFreteiro').value = q.freteiro || ''; $('#oFretePct').value = +q.fretePct || ''; $('#oFreteVal').value = +q.freteValor || ''; S.orcFreteBy = +q.freteValor ? 'v' : 'p';
  $('#oDias').value = Math.max(1, q.validade ? daysTo(q.validade) : 7);
  S.orcItems = (q.itens || []).map(i => ({ pid: i.pid, nome: i.nome, codigo: i.codigo || '', qtd: i.qtd, preco: i.preco }));
  renderOrc(); $('#oTitle').scrollIntoView({ behavior: 'smooth' });
}
function oEditEnd() {
  S.orcEdit = null; S.orcItems = []; $('#oCli').value = ''; $('#oObs').value = ''; $('#oFreteiro').value = ''; $('#oFretePct').value = ''; $('#oFreteVal').value = ''; S.orcFreteBy = 'p'; $('#oDias').value = 7; renderOrc();
}
$('#oEditCancel').onclick = oEditEnd;
// editing a sale loads it into the cart of its store, each lot on its own line; saving keeps its number, date and rate
function saleToCart(s) {
  if (!s || s.cancelada) return;
  const c = S.carts[s.loja];
  if (c.items.length && !c.editId && !confirm('O carrinho desta loja já tem produtos. Trocar pelos itens da venda?')) return;
  c.items = [];
  for (const i of s.itens || []) {
    const lk = i.pid && i.lt ? lotKey(i) : '', ex = c.items.find(x => x.pid && x.pid === i.pid && x.lk === lk && x.preco === i.preco);
    if (ex) ex.qtd += i.qtd; else c.items.push({ pid: i.pid, nome: i.nome, codigo: i.codigo || '', lk, qtd: i.qtd, preco: i.preco });
  }
  c.cur = s.moeda; c.pay = s.pagamento; c.editId = s.id; c.quoteId = null;
  show(s.loja); $('#cli-' + s.loja).value = s.cliente || ''; renderCart(s.loja);
  toast(`Venda nº ${s.id} no carrinho. Altere o que precisar e clique em Salvar alterações.`);
}
function saleEditEnd(l) { const c = S.carts[l]; c.editId = null; c.items = []; $('#cli-' + l).value = ''; renderCart(l); }
document.addEventListener('click', e => { const b = e.target.closest('[data-edits]'); if (b) saleToCart(S.sales.find(x => x.id === +b.dataset.edits)); });
function quoteToCart(q) {
  const c = S.carts[q.loja];
  if (c.items.length && !confirm('O carrinho desta loja já tem produtos. Trocar pelos itens do orçamento?')) return;
  c.items = q.itens.map(i => { const p = S.products.find(x => x.id === i.pid); return { pid: i.pid, nome: i.nome, codigo: i.codigo || '', lk: '', qtd: i.qtd, preco: i.preco }; });
  c.cur = q.moeda; c.quoteId = q.id;
  show(q.loja); $('#cli-' + q.loja).value = q.cliente || ''; renderCart(q.loja);
  toast(`Orçamento nº ${q.id} no carrinho. Confira e finalize a venda.${+q.freteValor ? ' O frete do orçamento não entra na venda.' : ''}`);
}
document.addEventListener('click', async e => {
  const pr = e.target.closest('[data-oprint]'), wa = e.target.closest('[data-owa]'), sell = e.target.closest('[data-osell]'), ca = e.target.closest('[data-ocancel]'), de = e.target.closest('[data-odel]');
  const find = b => S.quotes.find(q => q.id === +b.dataset[Object.keys(b.dataset)[0]]);
  if (pr) printNota(quoteDoc(find(pr)));
  if (wa) openWa(quoteDoc(find(wa)));
  if (sell) quoteToCart(find(sell));
  const edq = e.target.closest('[data-oedit]'); if (edq) oEditStart(S.quotes.find(q => q.id === +edq.dataset.oedit));
  if (ca) { if (!armed(ca, 'Confirmar', 'Cancelar')) return; ca.disabled = true; await act(() => api(`/quotes/${ca.dataset.ocancel}/cancel`, 'POST', {}), 'Orçamento cancelado.'); }
  if (de) { if (!armed(de, 'Apagar de vez?', 'Excluir')) return; de.disabled = true; await act(() => api(`/quotes/${de.dataset.odel}`, 'DELETE', {}), 'Orçamento excluído do sistema.'); }
});
function renderOrc() {
  oSetLoja();
  // the quote being edited may have been sold or cancelled meanwhile on another computer
  if (S.orcEdit && S.quotes.find(q => q.id === S.orcEdit)?.status !== 'aberto') { S.orcEdit = null; toast('O orçamento em edição não está mais em aberto.', true); }
  $('#oTitle').textContent = S.orcEdit ? `Editar orçamento nº ${String(S.orcEdit).padStart(6, '0')}` : 'Novo orçamento';
  $('#oEditCancel').hidden = !S.orcEdit; $('#oSave').textContent = S.orcEdit ? 'Salvar alterações' : 'Salvar orçamento';
  const l = $('#oLoja').value, cur = $('#oCur').value, o = cur === 'USD' ? 'BRL' : 'USD', sel = $('#oProd');
  if (document.activeElement !== sel) {
    const v = sel.value;
    sel.innerHTML = '<option value="">Selecione…</option>' + S.products.map(p => `<option value="${p.id}">${esc((p.codigo ? p.codigo + ' · ' : '') + p.nome)} — ${stockOf(p, l)} un. · ${fm(priceFor(p, cur), cur)}</option>`).join('');
    sel.value = v;
  }
  // a refresh from another computer must not wipe what is being typed in the item list
  if (!$('#oItems').contains(document.activeElement)) $('#oItems').innerHTML = S.orcItems.map((i, k) => { const p = S.products.find(x => x.id === i.pid), st = p ? stockOf(p, l) : 0;
    return `<tr><td>${i.codigo ? `<span class="num hint">${esc(i.codigo)}</span> ` : ''}${esc(i.nome)}</td><td class="r"><span class="pill num ${st < i.qtd ? 'warn' : ''}">${st}</span></td><td class="r"><input class="q" type="number" min="0" step="1" value="${i.qtd}" data-ok="${k}" data-of="q" aria-label="Quantidade"></td><td class="r"><input type="number" min="0" step="0.01" value="${i.preco}" data-ok="${k}" data-of="p" aria-label="Preço unitário"></td><td class="r num sub">${fm(i.qtd * i.preco, cur)}</td><td><button class="x" data-oi="${k}" aria-label="Remover">×</button></td></tr>`; }).join('')
    || '<tr><td colspan="6" class="empty">Adicione os produtos do orçamento.</td></tr>';
  oTotals();
  const f = $('#oFilter').value, L = S.quotes.filter(q => f === 'all' || q.status === f).slice(0, 300);
  const stPill = q => q.status === 'vendido' ? '<span class="pill ok">virou venda</span>' : q.status === 'cancelado' ? '<span class="pill bad">cancelado</span>' : qExpired(q) ? '<span class="pill warn">vencido</span>' : '<span class="pill">em aberto</span>';
  $('#orcList').innerHTML = L.length ? `<table><thead><tr><th>Nº</th><th>Data</th><th>Loja</th><th>Cliente</th><th>Itens</th><th>Válido até</th><th>Situação</th><th class="r">Total</th>${can('lucro') ? '<th class="r">Lucro previsto</th>' : ''}<th></th></tr></thead><tbody>${L.map(q => { const oc = q.moeda === 'USD' ? 'BRL' : 'USD';
    return `<tr class="${q.status === 'cancelado' ? 'cancel' : ''}"><td class="num">${String(q.id).padStart(6, '0')}</td><td class="num">${fDate(q.data)}</td><td><span class="pill ${q.loja.toLowerCase()}">${q.loja}</span></td><td>${esc(q.cliente || '—')}${q.origem === 'whatsapp' ? `<div><span class="pill ok">WhatsApp</span></div>` : q.origem === 'site' ? `<div><span class="pill ok">Loja online</span></div>${q.contato ? `<div class="hint num">${esc(q.contato)}</div>` : ''}` : ''}</td><td>${itemLines(q.itens, q.moeda)}</td><td class="num">${q.validade ? fDate(q.validade) : '—'}</td><td>${stPill(q)}</td><td class="r num"><b>${fm(q.total, q.moeda)}</b><div class="hint">${fm(saleIn(q, oc), oc)}</div>${+q.freteValor ? `<div class="hint">frete ${fm(+q.freteValor, q.moeda)}${q.freteiro ? ' · ' + esc(q.freteiro) : ''}</div>` : ''}</td>${can('lucro') ? (() => { const e = expProfit(q.itens || [], q.loja, q.moeda); return `<td class="r num"><b class="${e.p < 0 ? 'neg' : 'pos'}">${fm(e.p, q.moeda)}</b><div class="hint">margem ${marg(e.p, e.v)}</div><div class="hint">custo de hoje</div></td>`; })() : ''}
      <td class="r" style="white-space:nowrap"><button class="btn small" data-oprint="${q.id}">Imprimir</button> <button class="btn small" data-owa="${q.id}">WhatsApp</button>${q.status === 'aberto' ? ` <button class="btn small" data-oedit="${q.id}">Editar</button> <button class="btn small primary" data-osell="${q.id}">Vender</button> <button class="btn small danger" data-ocancel="${q.id}">Cancelar</button>` : ''}${q.status === 'cancelado' && can('excluir') ? ` <button class="btn small danger" data-odel="${q.id}">Excluir</button>` : ''}</td></tr>`; }).join('')}</tbody></table>`
    : `<div class="empty">${S.quotes.length ? 'Nenhum orçamento neste filtro.' : 'Nenhum orçamento ainda.'}</div>`;
}

/* ---------- transfer Paraguay → São Paulo ---------- */
$('#trDate').value = today();
const trfPct = () => Math.max(0, +$('#trFrete').value || 0);
const trfLeft = p => stockOf(p, 'PY') - S.trfItems.filter(i => i.pid === p.id).reduce((a, i) => a + i.qtd, 0);
// what is left of one lot in PY after the items already on the list ('' = the lot that expires first)
const trfLotLeft = (p, k) => { const x = k === lotKey({}) ? { qtd: noLotQty(p, 'PY') } : lotsOf(p, 'PY').find(y => lotKey(y) === k); return (x ? x.qtd : 0) - S.trfItems.filter(i => i.pid === p.id && i.lk === k).reduce((a, i) => a + i.qtd, 0); };
function fillTrLote() {
  const p = S.products.find(x => x.id === +$('#trProd').value), L = p ? lotsOf(p, 'PY') : [], free = p ? noLotQty(p, 'PY') : 0;
  $('#trLote').innerHTML = '<option value="">Vence primeiro</option>' + L.map(x => `<option value="${esc(lotKey(x))}">${esc(lotName(x))} · ${x.qtd} un.</option>`).join('') + (L.length && free > 0 ? `<option value="${esc(lotKey({}))}">Sem lote · ${free} un.</option>` : '');
}
$('#trProd').onchange = fillTrLote;
$('#trAdd').onclick = () => {
  const p = S.products.find(x => x.id === +$('#trProd').value), q = +$('#trQty').value, k = $('#trLote').value;
  if (!p) return toast('Escolha um produto com estoque no Paraguay.', true);
  if (!(q > 0)) return toast('Informe a quantidade.', true);
  if (q > trfLeft(p)) return toast(`O Paraguay só tem ${trfLeft(p)} un. de ${p.nome}.`, true);
  if (k && q > trfLotLeft(p, k)) return toast(`Este lote só tem ${trfLotLeft(p, k)} un. no Paraguay.`, true);
  const ex = S.trfItems.find(i => i.pid === p.id && i.lk === k);
  if (ex) ex.qtd += q; else S.trfItems.push({ pid: p.id, nome: p.nome, qtd: q, custo: +p.custo || 0, lk: k });
  $('#trQty').value = 1; $('#trProd').value = ''; fillTrLote(); renderTrf();
};
$('#trFrete').oninput = () => renderTrfItems();
$('#trItems').onclick = e => { const b = e.target.closest('[data-ti]'); if (b) { S.trfItems.splice(+b.dataset.ti, 1); renderTrf(); } };
function renderTrfItems() {
  const fp = trfPct();
  $('#trItems').innerHTML = S.trfItems.map((i, k) => `<tr><td>${esc(i.nome)}</td><td>${i.lk ? esc(lotName((([lote, validade]) => ({ lote, validade }))(JSON.parse(i.lk)))) : '<span class="hint">Vence primeiro</span>'}</td><td class="r num">${i.qtd}</td><td class="r num">${fm(i.custo, 'USD')}</td><td class="r num"><b>${fm(i.custo * (1 + fp / 100), 'USD')}</b><div class="hint">${fm(conv(i.custo * (1 + fp / 100), 'USD', 'BRL'), 'BRL')}</div></td><td class="r num">${fm(i.qtd * i.custo * (1 + fp / 100), 'USD')}</td><td><button class="x" data-ti="${k}" aria-label="Remover">×</button></td></tr>`).join('')
    || '<tr><td colspan="7" class="empty">Adicione os produtos que vão do Paraguay para São Paulo.</td></tr>';
  const sub = S.trfItems.reduce((a, i) => a + i.qtd * i.custo, 0), fv = sub * fp / 100, t = sub + fv, un = S.trfItems.reduce((a, i) => a + i.qtd, 0);
  $('#trTotal').textContent = S.trfItems.length ? `${fm(t, 'USD')}  ·  ${fm(conv(t, 'USD', 'BRL'), 'BRL')}` : '—';
  $('#trTotalSub').textContent = S.trfItems.length ? `${un} un. · mercadoria ${fm(sub, 'USD')} + frete ${nNum(fp)}% ${fm(fv, 'USD')} (${fm(conv(fv, 'USD', 'BRL'), 'BRL')})` : '';
}
$('#trSave').onclick = async () => {
  if (!S.trfItems.length) return toast('Adicione pelo menos um produto.', true);
  $('#trSave').disabled = true;
  const ok = await act(() => api('/transfers', 'POST', { data: $('#trDate').value, freteiro: $('#trFreteiro').value, fretePct: trfPct(), itens: S.trfItems.map(i => ({ pid: i.pid, qtd: i.qtd, lotePref: i.lk ? (([lote, validade]) => ({ lote, validade }))(JSON.parse(i.lk)) : null })) }), 'Transferência registrada. Estoque movido para São Paulo.');
  $('#trSave').disabled = false;
  if (ok) { S.trfItems = []; $('#trFreteiro').value = ''; $('#trFrete').value = ''; renderTrf(); }
};
function renderTrf() {
  const sel = $('#trProd'), v = sel.value, av = S.products.filter(p => trfLeft(p) > 0);
  if (document.activeElement !== sel) {
    sel.innerHTML = `<option value="">${av.length ? `Produtos com estoque no Paraguay (${av.length})` : 'Nenhum produto com estoque no Paraguay'}</option>` + av.map(p => `<option value="${p.id}">${esc((p.codigo ? p.codigo + ' · ' : '') + p.nome)}${firstLot(p, 'PY')?.lote ? ' · lote ' + esc(firstLot(p, 'PY').lote) : ''} — ${trfLeft(p)} un. no PY</option>`).join('');
    sel.value = av.some(p => p.id === +v) ? v : '';
  }
  renderTrfItems();
  const L = S.transfers.slice(0, 200);
  $('#trfList').innerHTML = L.length ? `<table><thead><tr><th>Data</th><th>Itens</th><th>Freteiro</th><th class="r">Frete</th><th>Registrado por</th><th class="r">Total em SP</th><th></th></tr></thead><tbody>${L.map(t => `<tr class="${t.cancelada ? 'cancel' : ''}"><td class="num">${fDate(t.data)}</td><td>${itemLines(t.itens)}</td><td>${esc(t.freteiro || '—')}</td><td class="r num">${nNum(+t.fretePct || 0)}%<div class="hint">${fm(+t.freteValor || 0, 'USD')}</div></td><td>${esc(t.criadoPor)}</td><td class="r num"><b>${fm(t.total, 'USD')}</b><div class="hint">${fm(conv(t.total, 'USD', 'BRL'), 'BRL')}</div></td><td class="r" style="white-space:nowrap">${t.cancelada ? '<span class="pill bad">cancelada</span>' + (can('excluir') ? ` <button class="btn small danger" data-delt="${t.id}">Excluir</button>` : '') : can('cancelar') ? `<button class="btn small danger" data-cancelt="${t.id}">Cancelar</button>` : ''}</td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Nenhuma transferência registrada.</div>';
}

/* ---------- WhatsApp bot ---------- */
// the server keeps the WhatsApp connection; this tab polls its state while it is open
let botS = null, botTimer = null, botDirty = false;
const BOT_ST = { conectado: ['Conectado', 'ok'], qr: ['Aguardando leitura do QR code', 'warn'], conectando: ['Conectando…', 'warn'], desconectado: ['Desconectado', 'bad'] };
async function loadBot() {
  if (S.tab !== 'bot') { clearInterval(botTimer); botTimer = null; return; }
  try { botS = await api('/bot'); } catch (e) { return; }
  paintBot();
}
/* ---------- online shop ---------- */
const shopUrl = () => location.origin + '/loja/';
const SH_TXT = { shNome: 'nome', shChamada: 'chamada', shSlogan: 'slogan', shSubtitulo: 'subtitulo', shSobre: 'sobre', shAviso: 'aviso', shPedidoMsg: 'pedidoMsg', shFechadaMsg: 'fechadaMsg', shInstagram: 'instagram', shEmail: 'email', shEndereco: 'endereco', shHorario: 'horario' };
let shTab = (() => { try { return localStorage.getItem('trw_shtab') || 'cfg'; } catch (e) { return 'cfg'; } })();
const shCats = () => S.shopCats || [];
const catName = id => shCats().find(c => c.id === id)?.nome || '';
// what the customer sees for a product in one store
// the price on the site: the one set only for the site, or else the system's price
const shPrice = (p, l) => +p.lojaPreco?.[l] > 0 ? +p.lojaPreco[l] : priceFor(p, l === 'PY' ? 'USD' : 'BRL');
const shLive = (p, l) => !p.lojaOculto && stockOf(p, l) > 0 && shPrice(p, l) > 0;
function renderShop() {
  const c = S.settings?.loja || {};
  const ativo = c.ativo !== false, on = l => c.lojas?.[l]?.ativo !== false;
  $('#shState').textContent = ativo ? 'Aberta' : 'Fechada'; $('#shState').className = 'pill ' + (ativo ? 'ok' : 'bad');
  $$('#shTabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.sh === shTab));
  $('#shPaneCfg').hidden = shTab !== 'cfg'; $('#shPaneProd').hidden = shTab !== 'prod'; $('#shPaneCat').hidden = shTab !== 'cat';
  const k = (cls, head, v, sub) => `<div class="kpi ${cls}"><span class="lbl">${head}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  const off = S.products.filter(p => p.lojaOculto).length;
  const open = (S.quotes || []).filter(q => q.origem === 'site' && q.status === 'aberto').length;
  $('#shKpis').innerHTML = ['PY', 'SP'].map(l => k(l.toLowerCase(), (l === 'PY' ? FLAG_PY : FLAG_BR) + ` À venda · ${LOJAS[l].nome}`, on(l) ? S.products.filter(p => shLive(p, l)).length + ' produtos' : 'desligada', on(l) ? 'com estoque e preço' : 'esta loja não aparece no site')).join('')
    + k('', 'Produtos ativos no site', S.products.length - off, off ? `${off} desativados` : 'todos ativados')
    + k('', 'Pedidos do site em aberto', open, 'em Orçamentos');
  if (shTab === 'cfg' && !$('#shPaneCfg').contains(document.activeElement)) {
    for (const [id, key] of Object.entries(SH_TXT)) $('#' + id).value = c[key] || '';
    $('#shPY').checked = on('PY'); $('#shSP').checked = on('SP'); $('#shWaPY').value = c.lojas?.PY?.whatsapp || ''; $('#shWaSP').value = c.lojas?.SP?.whatsapp || '';
    $('#shQtd').checked = !!c.mostrarEstoque; $('#shAtivo').checked = ativo;
    $('#shEsgot').checked = c.mostrarEsgotados !== false; $('#shSemPreco').checked = c.mostrarSemPreco !== false;
    $('#shValDias').value = c.validadeDias || '';
  }
  if (shTab === 'prod') renderShopProd();
  if (shTab === 'cat') renderShopCat();
}
const catOpts = (sel, blank) => `<option value="">${blank}</option>` + shCats().map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}${c.ativo ? '' : ' (desligada)'}</option>`).join('');
function shopProdList() {
  const f = $('#shPF').value.trim().toLowerCase(), cat = $('#shPCat').value, sit = $('#shPSit').value;
  return S.products.filter(p => matchP(p, f)
    && (!cat || (cat === '0' ? !p.categoriaId : p.categoriaId === +cat))
    && (!sit || (sit === 'on' ? !p.lojaOculto : sit === 'off' ? p.lojaOculto : sit === 'nostock' ? stockOf(p, 'PY') <= 0 && stockOf(p, 'SP') <= 0 : sit === 'noprice' ? !(shPrice(p, 'PY') > 0) && !(shPrice(p, 'SP') > 0) : sit === 'siteprice' ? +p.lojaPreco?.PY > 0 || +p.lojaPreco?.SP > 0 : !p.foto)));
}
function renderShopProd() {
  const ed = can('produtos'), cv = $('#shPCat').value;
  $('#shPCat').innerHTML = catOpts(null, 'Todas') + '<option value="0">Sem categoria</option>'; $('#shPCat').value = cv;
  $('#shPMove').innerHTML = '<option value="">Mover os listados para…</option>' + shCats().map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('') + '<option value="0">Sem categoria</option>';
  $$('.shbulk button, .shbulk select').forEach(b => { b.hidden = !ed; });
  // a site price being typed is not wiped by a data refresh
  if ($('#shPList').contains(document.activeElement) && document.activeElement.dataset.shpr) return;
  const L = shopProdList();
  $('#shPCount').textContent = `${L.length} de ${S.products.length} produtos · ${L.filter(p => !p.lojaOculto).length} ativos na loja`;
  const st = (p, l) => `<span class="pill num ${stockOf(p, l) <= 0 ? 'bad' : stockOf(p, l) <= 3 ? 'warn' : ''}">${stockOf(p, l)}</span>`;
  const pr = (p, l) => {
    const cur = l === 'PY' ? 'USD' : 'BRL', sys = priceFor(p, cur), own = +p.lojaPreco?.[l] || 0;
    const sysTxt = `<div class="hint">${sys > 0 ? 'Sistema: ' + fm(sys, cur) : 'sem preço no sistema'}</div>`;
    if (!ed) return (own ? fm(own, cur) : sys > 0 ? fm(sys, cur) : '<span class="pill warn">sem preço</span>') + (own ? sysTxt : '');
    return `<input type="number" class="shpr${own ? ' own' : ''}" data-shpr="${p.id}" data-l="${l}" min="0" step="0.01" value="${own || ''}" placeholder="padrão" aria-label="Preço no site ${l === 'PY' ? 'Paraguay' : 'São Paulo'}, ${esc(p.nome)}">${sysTxt}`;
  };
  $('#shPList').innerHTML = L.length ? `<table><thead><tr><th></th><th>Produto</th><th>Categoria</th><th class="r">Preço no site PY (US$)</th><th class="r">Preço no site SP (R$)</th><th class="r">PY</th><th class="r">BR</th><th class="r">No site</th></tr></thead><tbody>${L.map(p => `<tr class="${p.lojaOculto ? 'off' : ''}">
    <td>${p.foto ? `<img class="sh-thumb" src="/loja/foto/${p.id}?v=${p.foto}" alt="" loading="lazy">` : '<span class="sh-thumb ph">sem foto</span>'}</td>
    <td>${esc(p.nome)}<div class="hint">${esc([p.codigo, p.marca].filter(Boolean).join(' · '))}</div></td>
    <td>${ed ? `<select data-shcat="${p.id}">${catOpts(p.categoriaId, 'Sem categoria')}</select>` : esc(catName(p.categoriaId) || '—')}</td>
    <td class="r num">${pr(p, 'PY')}</td><td class="r num">${pr(p, 'SP')}</td><td class="r">${st(p, 'PY')}</td><td class="r">${st(p, 'SP')}</td>
    <td class="r"><label class="sw" title="${p.lojaOculto ? 'Desativado na loja' : 'Ativo na loja'}"><input type="checkbox" data-shon="${p.id}"${p.lojaOculto ? '' : ' checked'}${ed ? '' : ' disabled'} aria-label="Mostrar ${esc(p.nome)} na loja"><span></span></label></td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${S.products.length ? 'Nenhum produto encontrado.' : 'Nenhum produto cadastrado ainda.'}</div>`;
}
function renderShopCat() {
  const C = shCats(), ed = can('usuarios');
  const n = id => S.products.filter(p => p.categoriaId === id).length;
  $('#shCatList').innerHTML = C.length ? `<table><thead><tr><th>Ordem</th><th>Nome</th><th class="r">Produtos</th><th class="r">No site</th><th></th></tr></thead><tbody>${C.map((c, i) => `<tr class="${c.ativo ? '' : 'off'}">
    <td style="white-space:nowrap"><button class="btn small" data-catup="${c.id}"${i ? '' : ' disabled'} aria-label="Subir">↑</button> <button class="btn small" data-catdn="${c.id}"${i < C.length - 1 ? '' : ' disabled'} aria-label="Descer">↓</button></td>
    <td><input type="text" data-catnm="${c.id}" value="${esc(c.nome)}" maxlength="60" aria-label="Nome da categoria"></td>
    <td class="r num">${n(c.id)}</td>
    <td class="r"><label class="sw"><input type="checkbox" data-caton="${c.id}"${c.ativo ? ' checked' : ''} aria-label="Mostrar ${esc(c.nome)} no site"><span></span></label></td>
    <td class="r"><button class="btn small danger" data-catdel="${c.id}">Excluir</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhuma categoria ainda. Crie a primeira acima.</div>';
  $$('#shCatList input, #shCatList button').forEach(b => { if (!ed) b.disabled = true; });
  const un = S.products.filter(p => !p.categoriaId).length;
  if (un) $('#shCatList').insertAdjacentHTML('beforeend', `<p class="hint">${un} produto${un > 1 ? 's' : ''} sem categoria aparece${un > 1 ? 'm' : ''} na aba “Outros”. Escolha a categoria na aba Produtos.</p>`);
}
$('#shTabs').onclick = e => { const b = e.target.closest('[data-sh]'); if (!b) return; shTab = b.dataset.sh; try { localStorage.setItem('trw_shtab', shTab); } catch (x) {} renderShop(); };
$('#shSave').onclick = async () => {
  const body = { ...Object.fromEntries(Object.entries(SH_TXT).map(([id, key]) => [key, $('#' + id).value])), ativo: $('#shAtivo').checked, mostrarEstoque: $('#shQtd').checked,
    mostrarEsgotados: $('#shEsgot').checked, mostrarSemPreco: $('#shSemPreco').checked, validadeDias: +$('#shValDias').value || 7,
    lojas: { PY: { ativo: $('#shPY').checked, whatsapp: $('#shWaPY').value }, SP: { ativo: $('#shSP').checked, whatsapp: $('#shWaSP').value } } };
  if (await act(() => api('/loja/config', 'POST', body), 'Configurações da loja salvas.')) { document.activeElement?.blur(); renderShop(); }
};
$('#shCopy').onclick = async () => { try { await navigator.clipboard.writeText(shopUrl()); toast('Endereço copiado.'); } catch (e) { toast(shopUrl()); } };
['#shPF', '#shPCat', '#shPSit'].forEach(s => { $(s).oninput = renderShopProd; });
const shBulk = async (body, msg) => {
  const ids = shopProdList().map(p => p.id); if (!ids.length) return toast('Nenhum produto listado.', true);
  await act(() => api('/loja/produtos', 'POST', { ids, ...body }), msg(ids.length));
};
$('#shPOn').onclick = () => shBulk({ ativo: true }, n => `${n} produto${n > 1 ? 's' : ''} ativado${n > 1 ? 's' : ''} na loja.`);
$('#shPOff').onclick = () => shBulk({ ativo: false }, n => `${n} produto${n > 1 ? 's' : ''} desativado${n > 1 ? 's' : ''} na loja.`);
$('#shPMove').onchange = async e => { const v = e.target.value; if (v === '') return; e.target.value = ''; await shBulk({ categoriaId: +v || null }, n => `${n} produto${n > 1 ? 's' : ''} movido${n > 1 ? 's' : ''} para ${+v ? catName(+v) : 'sem categoria'}.`); };
$('#shPList').onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.shpr) e.target.blur(); };
$('#shPList').onchange = async e => {
  const t = e.target;
  if (t.dataset.shpr) {
    const v = Math.max(0, +String(t.value).replace(',', '.') || 0);
    t.blur();
    await act(() => api(`/loja/produtos/${t.dataset.shpr}/preco`, 'PUT', { loja: t.dataset.l, valor: v }), v ? 'Preço do site salvo.' : 'O site volta a usar o preço do sistema.');
  } else if (t.dataset.shon) await act(() => api('/loja/produtos', 'POST', { ids: [+t.dataset.shon], ativo: t.checked }), t.checked ? 'Produto ativado na loja.' : 'Produto desativado na loja.');
  else if (t.dataset.shcat) await act(() => api('/loja/produtos', 'POST', { ids: [+t.dataset.shcat], categoriaId: +t.value || null }), 'Categoria do produto alterada.');
};
$('#shCatAdd').onclick = async () => {
  const nome = $('#shCatNome').value.trim(); if (!nome) return toast('Informe o nome da categoria.', true);
  if (await act(() => api('/loja/categorias', 'POST', { nome }), 'Categoria criada.')) $('#shCatNome').value = '';
};
$('#shCatNome').onkeydown = e => { if (e.key === 'Enter') $('#shCatAdd').click(); };
const saveCat = (c, ch, msg) => act(() => api('/loja/categorias/' + c.id, 'PUT', { nome: c.nome, ativo: c.ativo, ...ch }), msg);
$('#shCatList').onchange = async e => {
  const t = e.target, c = shCats().find(x => x.id === +(t.dataset.catnm || t.dataset.caton)); if (!c) return;
  if (t.dataset.catnm) { if (!(await saveCat(c, { nome: t.value }, 'Categoria renomeada.'))) t.value = c.nome; }
  else await saveCat(c, { ativo: t.checked }, t.checked ? 'Categoria ligada no site.' : 'Categoria desligada no site.');
};
$('#shCatList').onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.catnm) e.target.blur(); };
$('#shCatList').onclick = async e => {
  const mv = e.target.closest('[data-catup],[data-catdn]'), del = e.target.closest('[data-catdel]');
  if (mv) {
    const ids = shCats().map(c => c.id), id = +(mv.dataset.catup || mv.dataset.catdn), i = ids.indexOf(id), j = mv.dataset.catup ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await act(() => api('/loja/categorias/ordem', 'POST', { ids }), 'Ordem das categorias salva.');
  } else if (del) {
    if (!armed(del, 'Confirmar exclusão', 'Excluir')) return;
    await act(() => api('/loja/categorias/' + del.dataset.catdel, 'DELETE', {}), 'Categoria excluída. Os produtos dela ficaram sem categoria.');
  }
};

function renderBot() {
  if (!botTimer) { botTimer = setInterval(loadBot, 3000); loadBot(); loadBotPrev(); }
}
function paintBot() {
  const b = botS, c = b.config, [lbl, cls] = BOT_ST[b.status] || [b.status, ''];
  $('#botState').textContent = lbl; $('#botState').className = 'pill ' + cls;
  $('#botInfo').textContent = b.status === 'conectado' ? `Conectado ao número +${b.numero}${b.nome ? ' (' + b.nome + ')' : ''}.`
    : b.erro || 'Use de preferência um número só para o bot. Ele funciona como o WhatsApp Web: o celular precisa ficar com internet.';
  $('#botQrBox').hidden = !(b.status === 'qr' && b.qr); if (b.qr) $('#botQr').src = b.qr;
  $('#botConnect').hidden = b.status === 'conectado'; $('#botConnect').disabled = b.status === 'conectando' || b.status === 'qr';
  $('#botLogout').hidden = b.status === 'desconectado';
  $('#botLast').textContent = c.ultimoEnvio ? 'Último câmbio enviado: ' + new Date(c.ultimoEnvio).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  if (botDirty) return;
  const gs = b.grupos.length ? b.grupos : c.grupo ? [{ id: c.grupo, nome: c.grupoNome || c.grupo }] : [];
  $('#botGroup').innerHTML = `<option value="">${gs.length ? 'Escolha o grupo' : b.status === 'conectado' ? 'Nenhum grupo encontrado' : 'Conecte o WhatsApp para ver os grupos'}</option>` + gs.map(g => `<option value="${esc(g.id)}">${esc(g.nome)}</option>`).join('');
  $('#botGroup').value = c.grupo || ''; $('#botEvery').value = c.intervalo || 30; $('#botOn').checked = !!c.ativo;
}
['botGroup', 'botEvery', 'botOn'].forEach(id => $('#' + id).addEventListener('input', () => { botDirty = true; }));
async function loadBotPrev() {
  try { const p = await api('/bot/previa/' + $('#botPrevLoja').value); $('#botPrevFx').value = p.cambio || 'Ainda não há câmbio cadastrado.'; $('#botPrevTab').value = p.tabela; } catch (e) {}
}
$('#botPrevLoja').onchange = loadBotPrev;
$('#botConnect').onclick = async () => { if (await act(() => api('/bot/conectar', 'POST', {}))) loadBot(); };
$('#botLogout').onclick = async () => { if (confirm('Desconectar o WhatsApp do bot? Para voltar será preciso ler o QR code de novo.') && await act(() => api('/bot/desconectar', 'POST', {}), 'WhatsApp desconectado.')) loadBot(); };
$('#botGroups').onclick = async () => { if (await act(() => api('/bot/grupos', 'POST', {}), 'Lista de grupos atualizada.')) { botDirty = false; loadBot(); } };
$('#botSave').onclick = async () => {
  const sel = $('#botGroup');
  const body = { grupo: sel.value, grupoNome: sel.value ? sel.selectedOptions[0].textContent : '', intervalo: +$('#botEvery').value || 30, ativo: $('#botOn').checked };
  if (await act(() => api('/bot/config', 'POST', body), 'Configuração do bot salva.')) { botDirty = false; loadBot(); }
};
$('#botTest').onclick = () => act(() => api('/bot/testar', 'POST', {}), 'Câmbio enviado no grupo.');

/* ---------- orders from WhatsApp ("/pedido ...") ---------- */
let bpD = null, bpDirty = false, bpV = null, bpT = 0, bpNoteId = null;
async function loadBped() {
  try { bpD = await api('/bot/pedidos'); bpV = S.v; } catch (e) { return; }
  paintBped();
}
function renderBped() {
  if (!bpD || bpV !== S.v) loadBped(); else paintBped();
  if (!$('#bpOut').value) bpPreview();
}
const fmd = (v, c) => fm(+v || 0, c);
function paintBped() {
  const c = bpD.config || {}, L0 = bpD.pedidos, ok = L0.filter(p => !p.cancelado);
  const mon = today().slice(0, 7), inMon = ok.filter(p => new Date(p.ts).toLocaleDateString('sv-SE').slice(0, 7) === mon);
  const k = (label, v, sub) => `<div class="kpi"><span class="lbl">${label}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  $('#bpKpis').innerHTML = k('Pedidos no mês', inMon.length, `${ok.length} no total`)
    + k('Total do mês', fmd(inMon.reduce((a, p) => a + p.totalUsd, 0), 'USD'), fmd(inMon.reduce((a, p) => a + p.totalBrl, 0), 'BRL'))
    + k('Peças no mês', inMon.reduce((a, p) => a + p.itens.reduce((x, i) => x + +i.qtd, 0), 0).toLocaleString('pt-BR'), 'somando todos os itens')
    + k('Último pedido', ok[0] ? fDate(new Date(ok[0].ts).toLocaleDateString('sv-SE')) : '—', ok[0] ? esc(ok[0].cliente || ok[0].autorNome || ok[0].chatNome || '') : 'nenhum ainda');
  $('#bpState').textContent = c.ativo === false ? 'Desligado' : 'Ligado'; $('#bpState').className = 'pill ' + (c.ativo === false ? 'bad' : 'ok');
  if (!bpDirty) {
    $('#bpTitulo').value = c.titulo || ''; $('#bpRodape').value = c.rodape || ''; $('#bpOn').checked = c.ativo !== false;
    $('#bpLancar').checked = c.lancar !== false; $('#bpLoja').value = c.loja || 'auto'; $('#bpValid').value = c.validadeDias || 7;
    const sel = new Set(c.grupos || []), gs = [...(bpD.grupos || [])];
    for (const g of sel) if (!gs.some(x => x.id === g)) gs.push({ id: g, nome: g });
    $('#bpGroups').innerHTML = gs.length ? gs.map(g => `<label class="check"><input type="checkbox" value="${esc(g.id)}"${sel.has(g.id) ? ' checked' : ''}> ${esc(g.nome)}</label>`).join('')
      : '<p class="hint">Conecte o WhatsApp em Bot WhatsApp para ver os grupos.</p>';
  }
  const f = $('#bpFind').value.trim().toLowerCase();
  const L = L0.filter(p => !f || [p.cliente, p.chatNome, p.autorNome, p.autor, ...p.itens.map(i => i.produto || i.nome)].some(x => (x || '').toLowerCase().includes(f)));
  $('#bpList').innerHTML = L.length ? `<table><thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Grupo / conversa</th><th>Itens</th><th class="r">Total</th><th>Pedido por</th><th>No sistema</th><th></th></tr></thead><tbody>${L.map(p => {
    const brl = p.itens.length && p.itens.every(i => i.moeda === 'BRL');
    return `<tr class="${p.cancelado ? 'cancel' : ''}"><td class="num">${String(p.id).padStart(6, '0')}</td><td class="num">${new Date(p.ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(p.cliente || '—')}</td><td>${esc(p.chatNome || '—')}</td>
      <td><div class="itlist">${p.itens.map(i => `<div class="it"><div><span class="num">${(+i.qtd).toLocaleString('pt-BR')}×</span> ${esc(i.produto || i.nome)} <span class="hint">${fmd(i.preco, i.moeda)}</span><span class="itv num">${fmd(i.total, i.moeda)}</span></div></div>`).join('')}</div></td>
      <td class="r num"><b>${brl ? fmd(p.totalBrl, 'BRL') : fmd(p.totalUsd, 'USD')}</b><div class="hint">${brl ? fmd(p.totalUsd, 'USD') : fmd(p.totalBrl, 'BRL')}</div>${p.cotacao ? `<div class="hint">câmbio ${fRate(p.cotacao)}</div>` : ''}</td>
      <td>${esc(p.autorNome || (p.autor ? '+' + p.autor : '—'))}</td>
      <td>${p.quoteId ? `<button class="btn small" data-goto="orc" title="Abrir Orçamentos">Orçamento nº ${String(p.quoteId).padStart(6, '0')}</button><div class="hint">${p.quoteLoja === 'PY' ? 'Paraguay' : 'São Paulo'} · ${p.quoteStatus === 'vendido' ? 'virou venda' + (p.vendaId ? ' nº ' + p.vendaId : '') : p.quoteStatus === 'cancelado' ? 'cancelado' : 'em aberto'}</div>` : '<span class="hint">não lançado</span>'}</td>
      <td class="r" style="white-space:nowrap"><button class="btn small" data-bpnote="${p.id}">${bpNoteId === p.id ? 'Fechar nota' : 'Ver nota'}</button>${p.cancelado ? ' <span class="pill bad">cancelado</span>' : ` <button class="btn small danger" data-bpcancel="${p.id}">Cancelar</button>`}${can('excluir') ? ` <button class="btn small danger" data-bpdel="${p.id}" title="Apaga o pedido de vez">Excluir</button>` : ''}</td></tr>`;
  }).join('')}</tbody></table>`
    : `<div class="empty">${L0.length ? 'Nenhum pedido nesta busca.' : 'Nenhum pedido recebido ainda. Mande /pedido num grupo com o bot.'}</div>`;
}
async function bpPreview() {
  try { $('#bpOut').value = (await api('/bot/pedidos/previa', 'POST', { texto: $('#bpIn').value })).texto; } catch (e) {}
}
$('#bpIn').addEventListener('input', () => { clearTimeout(bpT); bpT = setTimeout(bpPreview, 350); });
$('#bpFind').oninput = () => bpD && paintBped();
['bpTitulo', 'bpRodape', 'bpOn', 'bpLancar', 'bpLoja', 'bpValid'].forEach(id => $('#' + id).addEventListener('input', () => { bpDirty = true; }));
$('#bpGroups').addEventListener('change', () => { bpDirty = true; });
$('#bpSave').onclick = async () => {
  const body = { ativo: $('#bpOn').checked, lancar: $('#bpLancar').checked, loja: $('#bpLoja').value, validadeDias: +$('#bpValid').value || 7, titulo: $('#bpTitulo').value, rodape: $('#bpRodape').value, grupos: [...document.querySelectorAll('#bpGroups input:checked')].map(i => i.value) };
  if (await act(() => api('/bot/pedidos/config', 'POST', body), 'Configuração dos pedidos salva.')) { bpDirty = false; await loadBped(); bpPreview(); }
};
document.addEventListener('click', async e => {
  const n = e.target.closest('[data-bpnote]');
  if (n) {
    const id = +n.dataset.bpnote;
    if (bpNoteId === id) { bpNoteId = null; $('#bpNote').hidden = true; paintBped(); return; }
    try { $('#bpNote').value = (await api(`/bot/pedidos/${id}/nota`)).texto; bpNoteId = id; $('#bpNote').hidden = false; paintBped(); $('#bpNote').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    catch (x) { if (!x.handled) toast(x.message, true); }
  }
  const c = e.target.closest('[data-bpcancel]'); if (c) { if (!armed(c, 'Confirmar', 'Cancelar')) return; c.disabled = true; await act(() => api(`/bot/pedidos/${c.dataset.bpcancel}/cancel`, 'POST', {}), 'Pedido cancelado.'); }
  const d = e.target.closest('[data-bpdel]'); if (d) { if (!armed(d, 'Apagar de vez?', 'Excluir')) return; d.disabled = true; await act(() => api(`/bot/pedidos/${d.dataset.bpdel}`, 'DELETE', {}), 'Pedido excluído.'); }
});

(async () => {
  try {
    const me = await fetch('/api/me', { credentials: 'same-origin' });
    if (me.ok) return enter((await me.json()).user);
    const st = await (await fetch('/api/status', { credentials: 'same-origin' })).json();
    if (st.setup || st.setupExpired) { $('#setup').hidden = false; $('#sExp').hidden = !st.setupExpired; $('#sGo').disabled = !!st.setupExpired; return; }
    showLogin();
  } catch (e) { showLogin('Sem conexão com o servidor.'); }
})();
})();
