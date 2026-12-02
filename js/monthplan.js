// شهرك بلمحة: المتوفر ← ادخار ← فواتير ← للمصاريف. وبداية الشهر: وين بيروح الباقي من الشهر الماضي
import { toUSD, fromUSD, roundTo, CURRENCIES } from './money.js';
import { daysInMonth, addMonths, currentMonth, todayISO, monthLabel, iso } from './dates.js';
import { expectedIncome, budgetFor, savingsFor, cashMonth, monthStats, debtRemaining, itemMonth, isReserved, linkedDebtIds } from './calc.js';
import { incomeStatus } from './income.js';
import { fundHeld, fundEntry, removeFundEntry, fundFlowsFor, monthSaved } from './fund.js';
import { uid } from './store.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ---------- الدخل: اللي وصل + اللي لسّا جاي ---------- */
export function monthIncome(state, key) {
  const cur = currentMonth();
  let received = 0;
  for (const t of state.transactions) if (t.type === 'income' && t.date.startsWith(key)) received += Number(t.usd) || 0;
  if (key < cur) return { received, coming: 0, total: received, status: null };
  if (key > cur) { const e = expectedIncome(state, key).usd; return { received: 0, coming: e, total: e, status: null }; }
  const status = incomeStatus(state, key);
  return { received, coming: status.comingUSD, total: received + status.comingUSD, status };
}

/* ---------- الفواتير: الفئات الثابتة (أو مجموع اشتراكاتها إذا أكبر) ---------- */
export function monthBills(state, key) {
  const recs = (state.recurring || []).filter((r) => r.active !== false);
  const cats = state.categories.filter((c) => c.type === 'expense' && c.fixed).map((c) => {
    const mine = recs.filter((r) => r.categoryId === c.id)
      .map((r) => ({ r, usd: toUSD(state, Number(r.amount) || 0, r.currency) }))
      .filter((x) => Number.isFinite(x.usd));
    const recUSD = mine.reduce((s, x) => s + x.usd, 0);
    const budget = budgetFor(state, c, key);
    return { c, budget, recs: mine, recUSD, usd: Math.max(budget, recUSD) };
  }).filter((x) => x.usd > 0.005);
  return { cats, total: cats.reduce((s, x) => s + x.usd, 0) };
}

/*
 * المتوفر = رصيد البداية + الدخل (اللي وصل والجاي) + ديون راجعة + سحب من الصندوق.
 * منه: الادخار، الفواتير، الالتزامات والديون. اللي بيبقى «للمصاريف» بيتوزّع على الفئات.
 */
export function monthGlance(state, key = currentMonth(), today = todayISO()) {
  const cur = currentMonth();
  const isCur = key === cur;
  const opening = Number(state.settings.openings?.[key]) || 0;
  const inc = monthIncome(state, key);
  const savings = savingsFor(state, key);
  const B = monthBills(state, key);
  const linked = linkedDebtIds(state);
  let commits = 0;
  let debtOut = 0;
  let debtIn = 0;
  // اللي لسّا جاي (محجوز)
  if (isCur) {
    const c = cashMonth(state, today);
    commits = c.commits; debtOut = c.debtOut; debtIn = c.debtIn;
  } else if (key > cur) {
    for (const it of state.planItems) {
      if (!isReserved(it) || itemMonth(it) !== key) continue;
      const u = toUSD(state, Number(it.amount) || 0, it.currency);
      if (Number.isFinite(u)) commits += u;
    }
    for (const d of state.debts) {
      if (d.due !== key) continue;
      const u = toUSD(state, debtRemaining(d), d.currency);
      if (!Number.isFinite(u)) continue;
      if (d.direction === 'theyOwe') { if (!linked.has(d.id)) debtIn += u; } else debtOut += u;
    }
  }
  // اللي صار فعلاً بالشهر: مشتريات الخطة ومصاريف برا الميزانية (زكاة…)، ودفعات الديون
  let outside = 0;
  for (const t of state.transactions) {
    if (!t.date.startsWith(key)) continue;
    if (t.type === 'expense' && (t.planItemId || t.noDaily)) outside += Number(t.usd) || 0;
    else if (t.type === 'debt') {
      const u = Number(t.usd) || 0;
      if (t.flow === 'out') debtOut += u;
      else if (!linked.has(t.debtId)) debtIn += u;
    }
  }
  commits += outside;
  const F = fundFlowsFor(state, key);
  const available = opening + inc.total + debtIn + F.fromFund;
  const reserved = savings + B.total + commits + debtOut + F.toFund;
  const forExpenses = available - reserved;
  const flexCats = state.categories.filter((c) => c.type === 'expense' && !c.fixed);
  const catsTotal = flexCats.reduce((s, c) => s + budgetFor(state, c, key), 0);
  // المصروف من الفئات اليومية (بلا مشتريات الخطة والزكاة)
  let spentFlex = 0;
  const fixedIds = new Set(state.categories.filter((c) => c.fixed).map((c) => c.id));
  if (key <= cur) {
    for (const t of state.transactions) {
      if (t.type !== 'expense' || !t.date.startsWith(key) || t.planItemId || t.noDaily || fixedIds.has(t.categoryId)) continue;
      spentFlex += Number(t.usd) || 0;
    }
  }
  const [y, m] = key.split('-').map(Number);
  const dim = daysInMonth(y, m - 1);
  const daysLeft = isCur ? dim - Number(today.slice(8, 10)) + 1 : key > cur ? dim : 0;
  const remaining = forExpenses - spentFlex;
  return {
    key, isCur, opening, income: inc, savings, saved: monthSaved(state, key), bills: B, commits, debtOut, debtIn,
    fromFund: F.fromFund, toFund: F.toFund, available, reserved, forExpenses, catsTotal,
    gap: catsTotal - forExpenses, spentFlex, remaining, dim, daysLeft,
    perDay: daysLeft > 0 ? Math.max(0, remaining) / daysLeft : 0,
  };
}

/* ======================= بداية الشهر ======================= */
// المصاري بالمحافظ العادية قبل أول يوم بالشهر، ناقص اللي كان محجوز بالصندوق
export function leftoverAt(state, key) {
  const start = `${key}-01`;
  const b = new Map(state.accounts.map((a) => [a.id, Number(a.opening) || 0]));
  const add = (id, v) => { if (b.has(id)) b.set(id, b.get(id) + v); };
  for (const t of state.transactions) {
    if (!(t.date < start)) continue;
    if (t.type === 'expense') add(t.accountId, -t.amount);
    else if (t.type === 'income') add(t.accountId, t.amount);
    else if (t.type === 'transfer') { add(t.accountId, -t.amount); add(t.toAccountId, t.toAmount); }
    else if (t.type === 'debt') add(t.accountId, t.flow === 'in' ? t.amount : -t.amount);
  }
  let usd = 0;
  for (const a of state.accounts) {
    if (a.savings) continue;
    const u = toUSD(state, b.get(a.id) || 0, a.currency);
    if (Number.isFinite(u)) usd += u;
  }
  return r2(usd - fundHeld(state, start));
}

function createdKey(state) {
  if (!state.createdAt) return null;
  const d = new Date(state.createdAt);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// بداية شهر جديد لسّا ما توزّع باقيه؟
export function rolloverPending(state, today = todayISO()) {
  const key = today.slice(0, 7);
  if (state.settings.rollover?.[key] || !state.settings.onboarded) return null;
  const ck = createdKey(state);
  if (!ck || ck >= key) return null;
  const prev = addMonths(key, -1);
  const ms = monthStats(state, prev);
  // اللي انحط بالادخار بالشهر الماضي (صندوق + محافظ ادخار)
  let saved = monthSaved(state, prev);
  const savingIds = new Set(state.accounts.filter((a) => a.savings).map((a) => a.id));
  for (const t of state.transactions) {
    if (t.type === 'transfer' && t.date.startsWith(prev) && savingIds.has(t.toAccountId) && !savingIds.has(t.accountId)) saved += Number(t.usd) || 0;
  }
  return { key, prev, leftover: Math.max(0, Math.floor(leftoverAt(state, key) * 100) / 100), income: ms.income, spent: ms.expense, saved };
}

// اقتراح رصيد البداية: اللي بيكفّي لحتى يوصل أول دخل (أو المبلغ اللي حاطه لأول الشهر)
export function suggestOpening(state, key, leftover) {
  let first = null;
  for (const s of state.incomeSources) {
    if (s.kind === 'debt' || (s.schedule === 'once' && s.month !== key)) continue;
    const parts = s.parts?.length ? s.parts : [{ day: s.day || 1 }];
    for (const p of parts) { const d = Number(p.day) || 1; if (first == null || d < first) first = d; }
  }
  const [y, m] = key.split('-').map(Number);
  const flex = state.categories.filter((c) => c.type === 'expense' && !c.fixed).reduce((s, c) => s + budgetFor(state, c, key), 0);
  const bridge = first ? Math.ceil((flex / daysInMonth(y, m - 1)) * Math.max(0, first - 1)) : 0;
  const base = Math.max(Number(state.settings.buffer) || 0, bridge);
  return { amount: Math.min(leftover, Math.round(base)), firstDay: first };
}

function lastDayOf(key) {
  const [y, m] = key.split('-').map(Number);
  return iso(new Date(y, m - 1, daysInMonth(y, m - 1)));
}

/*
 * تطبيق التوزيع (جوّا store.update):
 * رصيد بداية بيضل بالمحافظ ويدخل بمصاري الشهر، والصندوق والهدف بينحجزوا، والدين بتنسجل دفعته.
 */
export function applyRollover(s, key, split) {
  const prev = addMonths(key, -1);
  const rec = { at: Date.now(), leftover: r2(split.leftover), opening: r2(split.opening), fund: 0, goalId: null, goalUSD: 0, debtId: null, debtUSD: 0, entries: [], payment: null };
  s.settings.openings = { ...(s.settings.openings || {}), [key]: r2(split.opening) };
  const note = `الباقي من ${monthLabel(prev, { year: false })}`;
  if (split.fund > 0.005) {
    const e = fundEntry(s, { kind: 'in', usd: split.fund, date: `${key}-01`, note, rollover: key });
    if (e) { rec.entries.push(e.id); rec.fund = e.usd; }
  }
  if (split.goalUSD > 0.005 && split.goalId) {
    const e = fundEntry(s, { kind: 'goalIn', usd: split.goalUSD, goalId: split.goalId, date: `${key}-01`, note, rollover: key });
    if (e) { rec.entries.push(e.id); rec.goalId = split.goalId; rec.goalUSD = e.usd; }
  }
  if (split.debtUSD > 0.005 && split.debtId) {
    const debt = s.debts.find((d) => d.id === split.debtId);
    if (debt) {
      const dec = CURRENCIES[debt.currency]?.decimals ?? 2;
      let amount = roundTo(fromUSD(s, split.debtUSD, debt.currency), dec);
      amount = Math.min(amount, debtRemaining(debt));
      if (Number.isFinite(amount) && amount > 0) {
        const acc = s.accounts.find((a) => !a.savings && a.currency === debt.currency && a.id === s.settings.defaultAccountId)
          || s.accounts.find((a) => !a.savings && a.currency === debt.currency);
        const paymentId = uid('pay');
        const txId = acc ? uid('tx') : null;
        const date = lastDayOf(prev);
        debt.payments = [...(debt.payments || []), { id: paymentId, amount, date, txId, rollover: key }];
        if (txId) {
          s.transactions.push({ id: txId, type: 'debt', debtId: debt.id, paymentId, flow: 'out', accountId: acc.id, amount, usd: r2(split.debtUSD), date, note: debt.person, createdAt: Date.now() });
        }
        rec.debtId = debt.id; rec.debtUSD = r2(split.debtUSD); rec.payment = { paymentId, txId };
      }
    }
  }
  s.settings.rollover = { ...(s.settings.rollover || {}), [key]: rec };
  return rec;
}

// إلغاء التوزيع (للتعديل أو التراجع)
export function undoRollover(s, key) {
  const rec = s.settings.rollover?.[key];
  if (!rec) return null;
  for (const id of rec.entries || []) removeFundEntry(s, id);
  if (rec.payment) {
    const debt = s.debts.find((d) => d.id === rec.debtId);
    if (debt) debt.payments = (debt.payments || []).filter((p) => p.id !== rec.payment.paymentId);
    if (rec.payment.txId) s.transactions = s.transactions.filter((t) => t.id !== rec.payment.txId);
  }
  const op = { ...(s.settings.openings || {}) };
  delete op[key];
  s.settings.openings = op;
  const ro = { ...(s.settings.rollover || {}) };
  delete ro[key];
  s.settings.rollover = ro;
  return rec;
}

// الباقي كان صفر: منعلّم الشهر بلا ما نزعجه
export function markRolloverEmpty(s, key) {
  s.settings.rollover = { ...(s.settings.rollover || {}), [key]: { at: Date.now(), leftover: 0, opening: 0, empty: true, entries: [] } };
}
