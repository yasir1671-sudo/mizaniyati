// وصل الراتب: بأي عملة، وقدّيش بالدولار، و«هاد كل الراتب؟» بدل زر «وصل كله»
import { h, icon, fill, openSheet, toast, haptic, segmented, selectButton, dateButton } from './ui.js';
import { badge } from './icons.js';
import { store, uid } from './store.js';
import { CURRENCIES, fmt, parseAmount, toUSD, fromUSD, rateOf, roundTo, rateText } from './money.js';
import { todayISO, monthLabel, currentMonth } from './dates.js';
import { incomeStatus, SOURCE_CATEGORY } from './income.js';
import { cashMonth, savingsFor } from './calc.js';
import { INCOME_KINDS, accountOpts } from './forms.js';
import { fundEntry, snapshot, restore } from './fund.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function openSalarySheet(source) {
  const st = store.state;
  const key = currentMonth();
  const S = incomeStatus(st, key).list.find((x) => x.source.id === source.id);
  if (!S) return;
  const k = INCOME_KINDS[source.kind] || INCOME_KINDS.other;
  const spendAcc = (cur) => st.accounts.filter((a) => !a.savings && a.currency === cur);
  const curs = Object.keys(CURRENCIES).filter((c) => spendAcc(c).length);
  const nextPart = S.parts.find((p) => !p.done);
  const startCur = curs.includes(source.currency) ? source.currency : curs[0] || 'USD';
  const expectUSD = S.parts.reduce((s, p) => s + p.usd, 0);
  const firstAmount = (cur) => {
    const usd = nextPart ? nextPart.remainingUSD : 0;
    const v = fromUSD(st, usd, cur);
    return Number.isFinite(v) && v > 0 ? String(roundTo(v, CURRENCIES[cur].decimals)) : '';
  };
  const d = {
    cur: startCur, amount: firstAmount(startCur), all: null, date: todayISO(),
    accountId: (spendAcc(startCur).find((a) => a.id === st.settings.defaultAccountId) || spendAcc(startCur)[0])?.id || '',
  };

  openSheet(`وصل «${source.name}»`, (body, close) => {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const conv = h('p', { class: 'sal-conv' });
    const question = h('div', { class: 'sal-q' });
    const amountInput = h('input', {
      class: 'amount-input', type: 'text', inputmode: 'decimal', value: d.amount, placeholder: '0', 'data-autofocus': true,
      'aria-label': 'المبلغ اللي وصل', oninput: (e) => { d.amount = e.target.value; refresh(); },
    });

    function usdNow() {
      const n = parseAmount(d.amount);
      return n > 0 ? toUSD(store.state, n, d.cur) : NaN;
    }

    function refresh() {
      const s = store.state;
      const usd = usdNow();
      const rate = rateOf(s, d.cur);
      if (d.cur === 'USD') fill(conv, []);
      else if (!rate) fill(conv, [h('span', { class: 'bad' }, `ما في سعر لـ ${CURRENCIES[d.cur].name}. حدده من «المال» أول.`)]);
      else fill(conv, [Number.isFinite(usd) ? `يعني ${fmt(usd)} حسب سعرك (الدولار بـ ${rateText(rate, d.cur)})` : `حسب سعرك: الدولار بـ ${rateText(rate, d.cur)}`]);
      // السؤال بيطلع بس إذا المبلغ أقل من الباقي المتوقع
      const restUSD = S.remainingUSD;
      const after = Number.isFinite(usd) ? Math.max(0, restUSD - usd) : restUSD;
      if (!Number.isFinite(usd) || after < 0.5) { fill(question, []); return; }
      const later = S.parts.filter((p) => !p.done && p.index !== nextPart?.index);
      const when = later.length ? `، بـ ${later.map((p) => p.day).join(' و')} الشهر` : '';
      if (d.all == null) d.all = false;
      const opt = (val, title, sub) => h('button', {
        type: 'button', class: `opt-row${d.all === val ? ' on' : ''}`, 'aria-pressed': String(d.all === val),
        onclick: () => { haptic('select'); d.all = val; refresh(); },
      }, h('span', { class: 'opt-dot' }), h('span', { class: 'row-main' }, h('b', null, title), h('span', { class: 'row-sub wrap' }, sub)));
      fill(question, [
        h('span', { class: 'field-label strong' }, `هاد كل ${source.name} هالشهر؟`),
        opt(false, 'لسّا في دفعات', `باقي متوقع ${fmt(after)}${when}`),
        opt(true, 'إيه، هاد كله', `${source.name} هالشهر ${fmt(S.receivedUSD + usd)}، وما عاد يستنى شي. الخطة بتتعدّل لحالها.`),
      ]);
    }

    function render() {
      const c = CURRENCIES[d.cur];
      const sym = h('span', { class: 'amount-cur' }, c.symbol);
      fill(body, [
        h('div', { class: 'sal-head' },
          badge(k.icon, k.tint || 'mint', 44),
          h('div', null,
            h('b', null, `متوقع ${fmt(expectUSD)} ب${monthLabel(key, { year: false })}`),
            h('span', null, S.receivedUSD > 0.5 ? `وصل لهلّق ${fmt(S.receivedUSD)}، باقي ${fmt(S.remainingUSD)}` : 'لسّا ما وصل شي'))),
        curs.length > 1 ? h('span', { class: 'field-label' }, 'بأي عملة وصلك؟') : null,
        curs.length > 1 ? segmented(curs.map((x) => ({ value: x, label: CURRENCIES[x].name })), d.cur, (v) => {
          d.cur = v; d.amount = firstAmount(v);
          d.accountId = (spendAcc(v).find((a) => a.id === store.state.settings.defaultAccountId) || spendAcc(v)[0])?.id || '';
          render();
        }, 'العملة') : null,
        h('div', { class: 'amount-wrap' }, c.prefix ? [sym, amountInput] : [amountInput, sym]),
        conv,
        question,
        h('div', { class: 'two' },
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'على أي محفظة'),
            selectButton({ value: d.accountId, title: 'المحفظة', options: accountOpts({ currency: d.cur }).filter((o) => spendAcc(d.cur).some((a) => a.id === o.value)), onChange: (v) => { d.accountId = v; render(); } })),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'التاريخ'),
            dateButton({ value: d.date, onChange: (v) => { d.date = v; render(); } }))),
        h('p', { class: 'field-hint' }, 'إذا غلطت، بتعدّلها من السجل، وبيطلع «تراجع» بعد الحفظ.'),
        err,
        h('button', { class: 'btn block', type: 'button', onclick: save }, icon('check', 18), 'سجّل'),
      ]);
      refresh();
    }

    function save() {
      const n = parseAmount(d.amount);
      if (!(n > 0)) { err.textContent = 'اكتب المبلغ اللي وصل.'; return; }
      const usd = toUSD(store.state, n, d.cur);
      if (!Number.isFinite(usd)) { err.textContent = `حدد سعر ${CURRENCIES[d.cur].name} أول.`; return; }
      if (!d.accountId) { err.textContent = 'اختار المحفظة.'; return; }
      let snap = null;
      const txId = uid('tx');
      store.update((s) => {
        snap = snapshot(s, ['settings', 'transactions']);
        s.transactions.push({
          id: txId, type: 'income', date: d.date, accountId: d.accountId, amount: n, usd: r2(usd),
          categoryId: SOURCE_CATEGORY[source.kind] || 'inc_other', note: source.name, sourceId: source.id, createdAt: Date.now(),
        });
        // «هاد كله»: الدفعات الباقية من هالمصدر ما عاد ننتظرها هالشهر
        if (d.all) {
          const x = incomeStatus(s, key).list.find((y) => y.source.id === source.id);
          const dis = { ...(s.settings.dismissed || {}) };
          for (const p of x?.parts || []) if (!p.done) dis[`src:${source.id}:${key}:${p.index}`] = true;
          s.settings.dismissed = dis;
        }
      });
      close();
      haptic('success');
      toast(`انسجل ${fmt(n, d.cur)} من «${source.name}»`, { action: 'تراجع', duration: 6000, onAction: () => store.update((s) => restore(s, snap)) });
      // بعد الراتب: ادخار الشهر لسّا ما انحط؟
      setTimeout(() => offerMonthSavings(), 600);
    }

    render();
  });
}

/* ---------- ادخار الشهر: بيسألك قبل ما يحطه بالصندوق ---------- */
export function offerMonthSavings({ force = false } = {}) {
  const st = store.state;
  const key = currentMonth();
  const c = cashMonth(st, todayISO());
  const left = r2(c.savingsLeft);
  if (left < 0.5) { if (force) toast('ادخار هالشهر انحط كله'); return; }
  const target = savingsFor(st, key);
  openSheet(`ادخار ${monthLabel(key, { year: false })}`, (body, close) => {
    const can = Math.max(0, Math.floor(c.spendable));
    const amt = Math.min(left, can);
    fill(body, [
      h('div', { class: 'sal-head' }, badge('coins', 'mint', 44),
        h('div', null, h('b', null, `تحط ${fmt(amt)} بصندوق الادخار هلّق؟`),
          h('span', null, target > left + 0.5 ? `من ${fmt(target)}، انحط منهم ${fmt(target - left)}` : 'شيله أول ما يوصل الدخل، قبل أي مصروف.'))),
      h('p', { class: 'hint' }, 'المصاري بتضل بمحفظتك، بس بتنحجز بالصندوق فما بتنصرف بالغلط.'),
      amt < left - 0.5 ? h('p', { class: 'result-line warn' }, `معك للصرف ${fmt(can)} بس، فحطينا اللي بيمشي هلّق. الباقي بتحطه بعدين.`) : null,
      h('div', { class: 'two' },
        h('button', { class: 'btn secondary', type: 'button', onclick: () => close() }, 'بعدين'),
        h('button', { class: 'btn', type: 'button', disabled: amt < 0.5, onclick: () => { close(); depositMonthSavings(amt); } }, icon('coins', 18), 'حطه بالصندوق')),
    ]);
  });
}

export function depositMonthSavings(usd) {
  const key = currentMonth();
  let id = null;
  store.update((s) => {
    const e = fundEntry(s, { kind: 'in', usd, monthly: true, month: key, note: `ادخار ${monthLabel(key, { year: false })}` });
    id = e?.id;
  });
  if (!id) return;
  haptic('success');
  toast(`انحط ${fmt(usd)} بصندوق الادخار`, {
    action: 'تراجع', duration: 6000,
    onAction: () => store.update((s) => { s.fund.log = s.fund.log.filter((e) => e.id !== id); }),
  });
}
