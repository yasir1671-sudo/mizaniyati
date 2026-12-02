// بداية الشهر: «بقي معك 112$، وين بدك تحطها؟» رصيد بداية، صندوق، هدف، أو سداد دين. ولا قرش بيختفي
import { h, icon, fill, openSheet, toast, haptic, selectButton, amountBox } from './ui.js';
import { badge } from './icons.js';
import { store } from './store.js';
import { fmt, parseAmount, toUSD } from './money.js';
import { monthLabel, currentMonth, addMonths } from './dates.js';
import { debtRemaining, monthStats } from './calc.js';
import { rolloverPending, suggestOpening, applyRollover, undoRollover, markRolloverEmpty } from './monthplan.js';
import { fundFree, snapshot, restore } from './fund.js';
import { setReportsMonth } from './views/reports.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => Math.max(0, parseAmount(v) || 0);
let dismissedKey = null;

// بتنفتح لحالها أول ما تفتح التطبيق بشهر جديد (مرة بالجلسة إذا سكّرتها)
export function checkMonthStart(open) {
  const P = rolloverPending(store.state);
  if (!P) return;
  if (P.leftover < 1) { store.update((s) => markRolloverEmpty(s, P.key), { silent: true }); return; }
  if (dismissedKey === P.key) return;
  openMonthStart({ open });
}

export function monthStartBanner(st, open) {
  const P = rolloverPending(st);
  if (!P || P.leftover < 1) return null;
  return h('div', { class: 'banner slim gold-banner' },
    h('span', { class: 'banner-ic' }, icon('wallet', 20)),
    h('p', null, `بقي معك ${fmt(P.leftover)} من ${monthLabel(P.prev, { year: false })}. وين بدك تحطهم؟`),
    h('button', { class: 'btn gold small', type: 'button', onclick: () => openMonthStart({ open }) }, 'وزّعهم'));
}

export function openMonthStart({ open = null, edit = false } = {}) {
  const st = store.state;
  const key = currentMonth();
  const prev = addMonths(key, -1);
  const rec = edit ? st.settings.rollover?.[key] : null;
  let P;
  if (rec && !rec.empty) {
    const ms = monthStats(st, prev);
    P = { key, prev, leftover: rec.leftover, income: ms.income, spent: ms.expense, saved: null };
  } else {
    P = rolloverPending(st);
  }
  if (!P) return;
  const L = P.leftover;
  const goals = st.goals.filter((g) => !(Number(g.target) > 0 && Number(g.saved) >= Number(g.target)) || g.id === rec?.goalId);
  const debts = st.debts.filter((x) => x.direction === 'iOwe' && (debtRemaining(x) > 0.005 || x.id === rec?.debtId));
  const sug = suggestOpening(st, key, L);
  const d = rec && !rec.empty
    ? { opening: rec.opening, fund: rec.fund, goalId: rec.goalId || goals[0]?.id || null, goal: rec.goalUSD, debtId: rec.debtId || debts[0]?.id || null, debt: rec.debtUSD }
    : { opening: sug.amount, fund: r2(L - sug.amount), goalId: goals.find((g) => g.useSurplus)?.id || goals[0]?.id || null, goal: 0, debtId: debts[0]?.id || null, debt: 0 };
  const freeNow = fundFree(st) - (rec?.fund || 0);

  openSheet(`أهلا ب${monthLabel(key, { year: false })}`, (body, close) => {
    const status = h('div', { class: 'ms-sum' });
    const go = h('button', { class: 'btn block', type: 'button', onclick: save }, `ابدأ ${monthLabel(key, { year: false })}`);
    const hints = {};
    const fields = {};
    // الباقي بيروح لحاله للصندوق (أو لرصيد البداية إذا عدّلت الصندوق بإيدك)
    const touched = new Set();
    const set = (k, v) => { d[k] = v; touched.add(k); balance(k); refresh(); };
    const box = (k, label) => { const b = amountBox({ value: d[k] || (k === 'opening' ? 0 : ''), label, onInput: (v) => set(k, num(v)) }); fields[k] = b.input; return b.el; };

    function balance(changed) {
      const others = (skip) => ['opening', 'fund', 'goal', 'debt'].filter((x) => x !== skip).reduce((s, x) => s + num(d[x]), 0);
      let target = null;
      if (changed !== 'fund' && !touched.has('fund')) target = 'fund';
      else if (changed !== 'opening' && !touched.has('opening')) target = 'opening';
      if (!target) return;
      d[target] = Math.max(0, r2(L - others(target)));
      if (fields[target]) fields[target].value = d[target] ? String(d[target]) : '';
    }
    function refresh() {
      const sum = r2(num(d.opening) + num(d.fund) + num(d.goal) + num(d.debt));
      const diff = r2(L - sum);
      const ok = Math.abs(diff) < 0.01;
      fill(status, [icon(ok ? 'check' : 'alert', 16), h('span', null, ok ? `وزّعت ${fmt(L)} من ${fmt(L)}` : diff > 0 ? `باقي ${fmt(diff)} ما إلهن مكان` : `زيادة ${fmt(-diff)} عن اللي معك`)]);
      status.className = `ms-sum ${ok ? 'ok' : 'warn'}`;
      go.disabled = !ok;
      if (hints.fund) hints.fund.textContent = `الحر فيه بيصير ${fmt(Math.max(0, freeNow) + num(d.fund))}`;
      const g = goals.find((x) => x.id === d.goalId);
      if (hints.goal && g) {
        const base = (Number(g.saved) || 0) - (rec?.goalId === g.id ? rec.goalUSD : 0);
        hints.goal.textContent = `جمعت ${fmt(base + num(d.goal))} من ${fmt(g.target)}`;
      }
      const debt = debts.find((x) => x.id === d.debtId);
      if (hints.debt && debt) {
        const remUSD = toUSD(st, debtRemaining(debt), debt.currency) + (rec?.debtId === debt.id ? rec.debtUSD : 0);
        hints.debt.textContent = Number.isFinite(remUSD) ? `باقي عليك ${fmt(Math.max(0, remUSD - num(d.debt)))}` : 'ما في سعر صرف لعملة الدين';
      }
    }

    function row(iconName, tint, title, sub, k, label, extra = null) {
      hints[k] = h('span', { class: 'row-sub wrap' }, sub);
      return h('div', { class: 'row ms-row' },
        badge(iconName, tint, 38),
        h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, title), extra, hints[k]),
        box(k, label));
    }

    const tiles = h('div', { class: 'ms-tiles' },
      h('div', null, h('small', null, 'دخلك'), h('b', { class: 'income' }, fmt(P.income))),
      h('div', null, h('small', null, 'صرفت'), h('b', null, fmt(P.spent))),
      P.saved != null ? h('div', null, h('small', null, 'ادّخرت'), h('b', null, fmt(P.saved))) : null);

    function buildRows() {
      const rows = [
        row('flag', 'teal', h('span', null, `رصيد بداية ل${monthLabel(key, { year: false })}`, !rec ? h('span', { class: 'tag mint' }, 'مقترح') : null),
          sug.firstDay && sug.firstDay > 1 ? `بيضل للصرف لحتى يوصل الدخل ${sug.firstDay} الشهر` : 'بيضل معك للصرف هالشهر', 'opening', 'رصيد البداية بالدولار'),
        row('coins', 'mint', 'صندوق الادخار', '', 'fund', 'للصندوق بالدولار'),
      ];
      if (goals.length) {
        const pick = goals.length > 1
          ? selectButton({ value: d.goalId, title: 'أي هدف؟', options: goals.map((g) => ({ value: g.id, label: g.name, icon: g.icon, tint: 'gold' })), onChange: (v) => { d.goalId = v; render(); } })
          : null;
        const g = goals.find((x) => x.id === d.goalId);
        rows.push(row(g?.icon || 'target', 'gold', goals.length > 1 ? 'هدف' : `هدف «${g?.name}»`, '', 'goal', 'للهدف بالدولار', pick ? h('span', { class: 'ms-pick' }, pick) : null));
      }
      if (debts.length) {
        const pick = debts.length > 1
          ? selectButton({ value: d.debtId, title: 'أي دين؟', options: debts.map((x) => ({ value: x.id, label: x.person, sub: `باقي ${fmt(debtRemaining(x), x.currency)}`, icon: 'people', tint: 'violet' })), onChange: (v) => { d.debtId = v; render(); } })
          : null;
        const x = debts.find((k) => k.id === d.debtId);
        rows.push(row('people', 'violet', debts.length > 1 ? 'سداد دين' : `سداد دين لـ ${x?.person}`, '', 'debt', 'لسداد الدين بالدولار', pick ? h('span', { class: 'ms-pick' }, pick) : null));
      }
      return rows;
    }

    function render() {
      const rows = buildRows();
      fill(body, [
        h('small', { class: 'ms-label' }, `${monthLabel(prev, { year: false })} خلص:`),
        tiles,
        h('div', { class: 'ms-hero' },
          badge('wallet', 'mint', 44),
          h('div', null, h('b', null, `بقي معك ${fmt(L)} بالمحافظ`), h('span', null, 'وين بدك تحطهم؟ ولا قرش بيختفي.'))),
        h('div', { class: 'rows sheet-rows' }, rows),
        status,
        go,
        h('button', { class: 'link-btn ms-link', type: 'button', onclick: () => { close(); setReportsMonth(prev); setTimeout(() => open?.('activity/reports'), 300); } }, `شو صار ب${monthLabel(prev, { year: false })} بالتفصيل؟`),
      ]);
      refresh();
    }

    function save() {
      const split = { leftover: L, opening: num(d.opening), fund: num(d.fund), goalId: d.goalId, goalUSD: goals.length ? num(d.goal) : 0, debtId: d.debtId, debtUSD: debts.length ? num(d.debt) : 0 };
      if (Math.abs(r2(L - split.opening - split.fund - split.goalUSD - split.debtUSD)) >= 0.01) return;
      let snap = null;
      store.update((s) => {
        snap = snapshot(s, ['settings', 'fund', 'goals', 'debts', 'transactions']);
        // تعديل: منرجّع التوزيع القديم ومنطبّق الجديد
        if (edit) undoRollover(s, key);
        applyRollover(s, key, split);
      });
      close();
      haptic('success');
      const parts = [`رصيد بداية ${fmt(split.opening)}`];
      if (split.fund > 0.005) parts.push(`للصندوق ${fmt(split.fund)}`);
      if (split.goalUSD > 0.005) parts.push(`للهدف ${fmt(split.goalUSD)}`);
      if (split.debtUSD > 0.005) parts.push(`للدين ${fmt(split.debtUSD)}`);
      toast(`بلّش ${monthLabel(key, { year: false })}: ${parts.join('، ')}`, { action: 'تراجع', duration: 7000, onAction: () => store.update((s) => restore(s, snap)) });
    }

    render();
  }, { onClose: () => { if (!edit && !store.state.settings.rollover?.[key]) dismissedKey = key; } });
}
