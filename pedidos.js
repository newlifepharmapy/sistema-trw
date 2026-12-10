// Order notes from WhatsApp: "/pedido 10pcs tg $78, 20 pcs lipoless 4x $57" in a group the bot is in
// becomes a numbered note with each line's total, the order total in dollars and reais, and is kept in history.
const { pool } = require('./db');

const TZ = () => process.env.TZ_LOJA || 'America/Asuncion';
const r2 = n => Math.round((+n || 0) * 100) / 100;
const nNum = (v, d = 2) => (+v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const nInt = v => (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const money = (v, cur) => (cur === 'BRL' ? 'R$ ' : 'US$ ') + nNum(v);
const rateTxt = v => nNum(v, 4).replace(/0{1,2}$/, '');
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const SCHEMA = `
create table if not exists bot_orders (
  id serial primary key,
  ts bigint not null,
  chat text not null default '',
  chat_nome text not null default '',
  autor text not null default '',
  autor_nome text not null default '',
  cliente text not null default '',
  texto text not null default '',
  itens jsonb not null default '[]'::jsonb,
  total_usd numeric not null default 0,
  total_brl numeric not null default 0,
  cotacao numeric not null default 0,
  cancelado boolean not null default false,
  cancelado_por text,
  cancelado_em bigint
);
create index if not exists bot_orders_ts_idx on bot_orders (ts desc);
alter table bot_orders add column if not exists quote_id int;`;
const migrate = () => pool.query(SCHEMA);

// "1.140,50", "1,140.50", "78", "78,5", "7.5", "1.500" (thousands) -> number
function parseNum(s) {
  let t = String(s).replace(/\s/g, '');
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (d >= 0 && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

const UNIT = String.raw`(?:pcs?|p[cç]s?\.?|pe[cç]as?|pe[cç]a|unid(?:ades?)?\.?|un\.?|und\.?|cx|caixas?|x)`;
const RE_QTY = new RegExp(String.raw`^(\d+(?:[.,]\d+)?)\s*${UNIT}?(?=\s|$)\s*`, 'i');
// price: "$78", "US$ 78", "U$78", "R$ 57,50", "78 usd", "57 reais", "@ 78"
const RE_PRICE = /(?:^|\s)(?:(us\$|u\$|r\$|\$|@)\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(usd|dolares|dólares|dolar|dólar|brl|reais|real)\b)\s*(?:cada|c\/u|cu|un|unid|und)?\.?\s*$/i;

// one line of the order: quantity, name, unit price and its currency
function parseItem(raw) {
  const s = raw.replace(/^[\s\-•▪️*·]+/, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const q = s.match(RE_QTY);
  if (!q) return { erro: s };
  const qtd = parseNum(q[1]);
  let rest = s.slice(q[0].length).trim();
  const p = rest.match(RE_PRICE);
  let preco = null, moeda = 'USD';
  if (p) {
    preco = parseNum(p[2] || p[3]);
    const sym = fold(p[1] || p[4]);
    moeda = /^(r\$|brl|reais|real)$/.test(sym) ? 'BRL' : 'USD';
    rest = rest.slice(0, p.index).trim();
  }
  const nome = rest.replace(/\s+(a|por|de|=|-|:)$/i, '').replace(/^(de|do|da)\s+/i, '').trim();
  if (!(qtd > 0) || !nome) return { erro: s };
  return { qtd, nome, preco: preco > 0 ? preco : null, moeda };
}

// the text after "/pedido": items separated by commas, semicolons or new lines.
// A first part with no quantity is the customer's name ("/pedido Maria: 10 tg $78").
function parse(text) {
  let body = String(text || '').replace(/^\s*\/pedidos?\b[:\s]*/i, '');
  let cliente = '';
  const head = body.match(/^\s*(?:cliente|para)?\s*:?\s*([^\d\n,;:][^\n,;:]*?)\s*[:\n]/i);
  if (head && !RE_PRICE.test(head[1])) { cliente = head[1].replace(/^(cliente|para)\s+/i, '').trim(); body = body.slice(head[0].length); }
  const parts = body.split(/\n|;|,(?=\s|[^\d])/).map(x => x.trim()).filter(Boolean);
  const itens = [], erros = [];
  for (const part of parts) {
    const it = parseItem(part);
    if (!it) continue;
    if (it.erro) {
      // "Cliente João" as the first part, without the colon
      if (!itens.length && !erros.length && !cliente && /^(cliente|para)\s+\S/i.test(it.erro)) { cliente = it.erro.replace(/^(cliente|para)\s+/i, '').trim(); continue; }
      erros.push(it.erro);
    } else itens.push(it);
  }
  return { cliente, itens, erros };
}

// a typed name equal to a product's code or name shows the product's name and, without a typed price, uses its price
async function matchCatalog(itens) {
  const need = itens.filter(i => i.nome);
  if (!need.length) return;
  const { rows } = await pool.query('select id, codigo, nome, preco_usd, preco_brl from products where ativo');
  for (const it of need) {
    const k = fold(it.nome);
    const hits = rows.filter(p => (p.codigo && fold(p.codigo) === k) || fold(p.nome) === k);
    if (hits.length !== 1) continue;
    const p = hits[0];
    it.produto = p.nome; it.pid = p.id; it.codigo = p.codigo || '';
    if (it.preco == null) {
      if (+p.preco_usd > 0) { it.preco = +p.preco_usd; it.moeda = 'USD'; it.doCadastro = true; }
      else if (+p.preco_brl > 0) { it.preco = +p.preco_brl; it.moeda = 'BRL'; it.doCadastro = true; }
    }
  }
}

async function currentRate() {
  const { rows } = await pool.query('select cotacao from settings where id=1');
  return rows[0] && +rows[0].cotacao || 0;
}

// works out every line and the totals; lines with no price are reported instead of guessed
async function build(text) {
  const p = parse(text);
  await matchCatalog(p.itens);
  const rate = await currentRate();
  const semPreco = p.itens.filter(i => i.preco == null);
  const itens = p.itens.filter(i => i.preco != null).map(i => ({ ...i, total: r2(i.qtd * i.preco) }));
  const toUsd = (v, cur) => cur === 'USD' ? v : rate ? v / rate : 0;
  const totalUsd = r2(itens.reduce((a, i) => a + toUsd(i.total, i.moeda), 0));
  const allBrl = itens.length && itens.every(i => i.moeda === 'BRL');
  const totalBrl = allBrl ? r2(itens.reduce((a, i) => a + i.total, 0)) : r2(totalUsd * rate);
  return { cliente: p.cliente, itens, semPreco, erros: p.erros, rate, totalUsd, totalBrl, moeda: allBrl ? 'BRL' : 'USD', pecas: itens.reduce((a, i) => a + i.qtd, 0) };
}

const HELP = [
  '🧾 *Como fazer um pedido*',
  '',
  'Escreva */pedido* e os itens separados por vírgula ou um por linha:',
  '_quantidade, produto e preço de cada um_',
  '',
  '/pedido 10pcs tg $78, 20 pcs lipoless 4x $57',
  '',
  'Para pôr o nome do cliente:',
  '/pedido Maria: 10 tg $78, 5 tirzec R$ 350',
  '',
  '💵 $ ou US$ = dólar · R$ = reais',
].join('\n');

// the note sent back in the chat
function noteText(o, cfg = {}) {
  const d = new Date(o.ts || Date.now());
  const L = [];
  if (cfg.titulo) L.push(`*${String(cfg.titulo).toUpperCase()}*`);
  L.push(o.id ? `🧾 *NOTA DE PEDIDO Nº ${String(o.id).padStart(6, '0')}*` : '🧾 *NOTA DE PEDIDO* _(prévia)_');
  L.push(`📅 ${d.toLocaleDateString('pt-BR', { timeZone: TZ() })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ() })}`);
  if (o.cliente) L.push(`👤 Cliente: *${o.cliente}*`);
  if (o.autorNome) L.push(`✍️ Pedido por: ${o.autorNome}`);
  L.push('━━━━━━━━━━━━━━━━');
  o.itens.forEach((i, n) => {
    const nome = i.produto || (i.nome.length <= 3 ? i.nome.toUpperCase() : i.nome.charAt(0).toUpperCase() + i.nome.slice(1));
    L.push(`*${n + 1}. ${nome}*`);
    L.push(`    ${nInt(i.qtd)} pcs × ${money(i.preco, i.moeda)} = *${money(i.total, i.moeda)}*${i.doCadastro ? ' _(preço do cadastro)_' : ''}`);
  });
  L.push('━━━━━━━━━━━━━━━━');
  L.push(`📦 ${o.itens.length} ${o.itens.length === 1 ? 'item' : 'itens'} · ${nInt(o.pecas)} ${o.pecas === 1 ? 'peça' : 'peças'}`);
  if (o.moeda === 'BRL') {
    L.push(`💰 *TOTAL: ${money(o.totalBrl, 'BRL')}*`);
    if (o.rate) L.push(`💵 Em dólar: ${money(o.totalUsd, 'USD')}`);
  } else {
    L.push(`💰 *TOTAL: ${money(o.totalUsd, 'USD')}*`);
    if (o.rate) L.push(`🇧🇷 Em reais: ${money(o.totalBrl, 'BRL')}`);
  }
  if (o.rate) L.push(`💱 Câmbio: R$ ${rateTxt(o.rate)}`);
  const warn = [...(o.semPreco || []).map(i => `• ${nInt(i.qtd)} ${i.nome} — falta o preço`), ...(o.erros || []).map(e => `• "${e}" — não entendi`)];
  if (warn.length) L.push('', '⚠️ *Fora da nota:*', ...warn, '_Corrija e mande o /pedido de novo._');
  if (o.quote) L.push('', `📋 Lançado no sistema: orçamento nº ${String(o.quote.id).padStart(6, '0')} (${o.quote.loja === 'PY' ? 'Paraguay' : 'São Paulo'})`);
  if (cfg.rodape) L.push('', `_${cfg.rodape}_`);
  return L.join('\n');
}

// "/pedido ..." received by the bot: saves the order and answers with its note (or with the help text)
async function fromChat({ text, chat, chatNome, autor, autorNome }, cfg) {
  const o = await build(text);
  if (!o.itens.length) {
    if (!o.semPreco.length && !o.erros.length) return HELP;
    return noteWarnOnly(o) + '\n\n' + HELP;
  }
  const { rows } = await pool.query(`insert into bot_orders (ts,chat,chat_nome,autor,autor_nome,cliente,texto,itens,total_usd,total_brl,cotacao)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id, ts`,
    [Date.now(), chat || '', chatNome || '', autor || '', autorNome || '', o.cliente, String(text).slice(0, 4000), JSON.stringify(o.itens.map(({ qtd, nome, produto, pid, preco, moeda, total, doCadastro }) => ({ qtd, nome, produto, pid, preco, moeda, total, doCadastro }))), o.totalUsd, o.totalBrl, o.rate]);
  const id = rows[0].id;
  let quote = null;
  if (cfg.lancar !== false) {
    try { quote = await toQuote(id, o, { chatNome, autor, autorNome }, cfg); }
    catch (e) { console.error('Bot WhatsApp: pedido não lançado como orçamento:', e.message); }
  }
  return noteText({ ...o, id, ts: +rows[0].ts, autorNome, quote }, cfg);
}
const todayLocal = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ() });
// the order goes into the system as an open quote ("Orçamentos"), the same as one typed in by hand:
// it does not touch stock, and "Vender" there turns it into a sale. The store follows the order's currency
// (all in reais goes to São Paulo, otherwise Paraguay) unless one store is chosen in the tab.
async function toQuote(orderId, o, who, cfg) {
  if (!o.rate) return null;
  const loja = cfg.loja === 'PY' || cfg.loja === 'SP' ? cfg.loja : o.moeda === 'BRL' ? 'SP' : 'PY';
  const moeda = loja === 'PY' ? 'USD' : 'BRL';
  const conv = (v, cur) => cur === moeda ? v : moeda === 'USD' ? v / o.rate : v * o.rate;
  const itens = [];
  for (const i of o.itens) {
    const preco = r2(conv(i.preco, i.moeda));
    if (i.pid) {
      const { rows: lt } = await pool.query(`select lote, validade from stock_lots where product_id=$1 and loja=$2 and qtd > 0 order by validade = '', validade, id limit 1`, [i.pid, loja]);
      itens.push({ pid: i.pid, nome: i.produto, codigo: i.codigo || '', lote: lt[0]?.lote || '', validade: lt[0]?.validade || '', qtd: i.qtd, preco });
    } else itens.push({ pid: null, nome: i.nome.length <= 3 ? i.nome.toUpperCase() : i.nome.charAt(0).toUpperCase() + i.nome.slice(1), codigo: '', lote: '', validade: '', qtd: i.qtd, preco });
  }
  const total = r2(itens.reduce((a, i) => a + i.qtd * i.preco, 0));
  const dias = Math.min(365, Math.max(1, Math.round(+cfg.validadeDias || 7)));
  const validade = new Date(Date.parse(todayLocal() + 'T12:00:00Z') + dias * 864e5).toISOString().slice(0, 10);
  const obs = [`Pedido pelo WhatsApp nº ${String(orderId).padStart(6, '0')}`, who.chatNome && 'Conversa: ' + who.chatNome, who.autorNome && 'Pedido por: ' + who.autorNome].filter(Boolean).join(' · ');
  const { rows } = await pool.query(`insert into quotes (loja,data,ts,moeda,cliente,obs,validade,itens,total,cotacao,vendedor_id,vendedor_nome,subtotal,origem,contato)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,null,'Bot WhatsApp',$9,'whatsapp',$11) returning id`,
    [loja, todayLocal(), Date.now(), moeda, o.cliente || '', obs, validade, JSON.stringify(itens), total, o.rate, who.autor || '']);
  const qid = rows[0].id;
  // linked to the registered customer with the same name, like any quote
  await pool.query(`update quotes set cliente_id = (select id from customers where ativo and lower(nome) = lower(trim(quotes.cliente)) order by id limit 1) where id=$1`, [qid]);
  await pool.query('update bot_orders set quote_id=$1 where id=$2', [qid, orderId]);
  return { id: qid, loja };
}
// cancelling the order also cancels its quote, while the quote is still open
async function cancel(id, por) {
  const { rows } = await pool.query('update bot_orders set cancelado=true, cancelado_por=$1, cancelado_em=$2 where id=$3 and not cancelado returning quote_id', [por, Date.now(), id]);
  if (!rows[0]) return false;
  if (rows[0].quote_id) await pool.query(`update quotes set status='cancelado', cancelado_por=$1, cancelado_em=$2 where id=$3 and status='aberto'`, [por, Date.now(), rows[0].quote_id]);
  return true;
}
function noteWarnOnly(o) {
  return ['⚠️ *Não consegui montar o pedido.*', ...o.semPreco.map(i => `• ${nInt(i.qtd)} ${i.nome} — falta o preço`), ...o.erros.map(e => `• "${e}" — não entendi`)].join('\n');
}
// the same note for a preview in the system, without saving
async function preview(text, cfg) {
  const o = await build(text);
  if (!o.itens.length) return (o.semPreco.length || o.erros.length ? noteWarnOnly(o) + '\n\n' : '') + HELP;
  return noteText({ ...o, id: 0, ts: Date.now(), autorNome: '' }, cfg);
}

const isCommand = text => /^\s*\/pedidos?(\b|$)/i.test(String(text || ''));
const mapOrder = r => ({ quoteId: r.quote_id || null, id: r.id, ts: +r.ts, chat: r.chat, chatNome: r.chat_nome, autor: r.autor, autorNome: r.autor_nome, cliente: r.cliente, texto: r.texto, itens: r.itens, totalUsd: +r.total_usd, totalBrl: +r.total_brl, cotacao: +r.cotacao, cancelado: r.cancelado, canceladoPor: r.cancelado_por });
// a saved order's note, as it was sent
const savedNote = (r, cfg) => noteText({ quote: r.quoteId ? { id: r.quoteId, loja: r.quoteLoja } : null, id: r.id, ts: r.ts, cliente: r.cliente, autorNome: r.autorNome, itens: r.itens, rate: r.cotacao, totalUsd: r.totalUsd, totalBrl: r.totalBrl,
  moeda: r.itens.length && r.itens.every(i => i.moeda === 'BRL') ? 'BRL' : 'USD', pecas: r.itens.reduce((a, i) => a + +i.qtd, 0) }, cfg);

module.exports = { cancel, migrate, parse, parseNum, build, noteText, fromChat, preview, isCommand, mapOrder, savedNote, HELP };
