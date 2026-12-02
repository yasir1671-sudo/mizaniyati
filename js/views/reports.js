// التقارير: أرقام الشهر، المصروف حسب الفئة، وآخر 6 شهور
import { h, fill, icon } from '../ui.js';
import { badge } from '../icons.js';
import { store, catLabel, catIcon, catTint } from '../store.js';
import { fmt } from '../money.js';
import { addMonths, currentMonth, monthLabel, MONTHS, SHORT_MONTHS, daysInMonth, todayISO, daysText } from '../dates.js';
import { monthStats, monthTx, budgetFor, budgetTotals } from '../calc.js';
import { group, bar } from '../components.js';

let selected = null;
let showTable = false;
let month = null;

// فتح التحليل على شهر معيّن (مثلاً من شاشة بداية الشهر)
export function setReportsMonth(key) { month = key; selected = null; }

// مصروف الشهر لحد يوم معيّن (مشان المقارنة تكون عادلة: أول 5 أيام مع أول 5 أيام)
function expenseUntil(st, key, day) {
  let v = 0;
  for (const t of monthTx(st, key)) if (t.type === 'expense' && Number(t.date.slice(8, 10)) <= day) v += Number(t.usd) || 0;
  return v;
}

export function renderReportsPage({ open }) {
  month ||= currentMonth();
  const st = store.state;
  const ms = monthStats(st, month);
  return [
    h('div', { class: 'month-nav' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'الشهر السابق', onclick: () => { month = addMonths(month, -1); redraw(); } }, icon('chevR')),
      h('strong', null, monthLabel(month)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'الشهر التالي', onclick: () => { month = addMonths(month, 1); redraw(); } }, icon('chevL'))),
    insightsGroup(st, month, ms),
    statsGroup(st, month, ms),
    categoryGroup(st, ms, month),
    trendGroup(st, month),
  ];
  function redraw() { store.update(() => {}, {}); }
}

// ملاحظات ذكية: توقّع آخر الشهر، والفئة اللي زادت عن معدلها
function insightsGroup(st, key, ms) {
  const tips = [];
  const cur = currentMonth();
  if (key === cur && ms.expense > 0.005) {
    const [y, m] = key.split('-').map(Number);
    const day = Number(todayISO().slice(8, 10));
    const dim = daysInMonth(y, m - 1);
    if (day >= 5) {
      const projected = (ms.expense / day) * dim;
      const budget = budgetTotals(st, key).total;
      const over = budget > 0 && projected > budget * 1.05;
      tips.push({ iconName: over ? 'alert' : 'trend', tint: over ? 'coral' : 'teal', text: `إذا كمّلت بهالمعدل، رح تصرف بآخر الشهر حوالي ${fmt(projected)}${budget > 0 ? (over ? `، يعني أكتر من ميزانيتك (${fmt(budget)}).` : `، وهاد ضمن ميزانيتك (${fmt(budget)}).`) : '.'}` });
    }
  }
  // مقارنة كل فئة بمعدل آخر 3 شهور
  const prev = [1, 2, 3].map((i) => monthStats(st, addMonths(key, -i)));
  let best = null;
  for (const [id, v] of ms.byCat) {
    const avg = prev.reduce((s, p) => s + (p.byCat.get(id) || 0), 0) / 3;
    if (avg < 5 || v - avg < 10) continue;
    const pct = Math.round(((v - avg) / avg) * 100);
    if (pct >= 25 && (!best || pct > best.pct)) best = { id, pct, v, avg };
  }
  if (best) {
    const c = st.categories.find((x) => x.id === best.id);
    tips.push({ iconName: catIcon(c), tint: catTint(c), text: `صرفك على ${catLabel(c)} هالشهر أكتر من معدلك بـ ${best.pct}% (المعدل ${fmt(best.avg)}).` });
  }
  if (!tips.length) return null;
  return group('ملاحظات', tips.map((t) => h('div', { class: 'insight' }, badge(t.iconName, t.tint, 36), h('p', null, t.text))));
}

function line(label, value, sub, cls = '') {
  return h('div', { class: 'row' },
    h('span', { class: 'row-main' },
      h('span', { class: 'row-title' }, label),
      sub ? h('span', { class: 'row-sub wrap' }, sub) : null),
    h('span', { class: 'row-end' }, h('span', { class: `amount ${cls}`.trim() }, value)));
}

function statsGroup(st, month, ms) {
  const prevKey = addMonths(month, -1);
  const prev = monthStats(st, prevKey);
  const cur = currentMonth();
  const [y, m] = month.split('-').map(Number);
  let days = 0;
  if (month < cur) days = daysInMonth(y, m - 1);
  else if (month === cur) days = Number(todayISO().slice(8, 10));

  // المقارنة مع الشهر الماضي لنفس اليوم (بالشهر الحالي)، وبالشهور اللي خلصت الشهر كله.
  // بأول 3 أيام ما منقارن: الرقم بيكون مضلّل
  let change = null;
  const prevName = MONTHS[Number(prevKey.slice(5)) - 1];
  const isCur = month === cur;
  const prevComparable = isCur ? expenseUntil(st, prevKey, days) : prev.expense;
  if (isCur && days < 4) change = 'المقارنة مع الشهر الماضي بتبيّن بعد كم يوم';
  else if (prevComparable > 0.005 && ms.expense > 0.005) {
    const pct = Math.round(((ms.expense - prevComparable) / prevComparable) * 100);
    const when = isCur ? `أول ${daysText(days)} من ${prevName}` : prevName;
    change = Math.abs(pct) < 3 ? `قريب من ${when}` : `${pct > 0 ? 'أكتر' : 'أقل'} بـ ${Math.abs(pct)}% من ${when}`;
  }

  const expenses = monthTx(st, month).filter((t) => t.type === 'expense');
  const biggest = expenses.reduce((best, t) => ((Number(t.usd) || 0) > (Number(best?.usd) || 0) ? t : best), null);
  const bigCat = biggest ? st.categories.find((c) => c.id === biggest.categoryId) : null;
  // الباقي من الشهر الماضي (رصيد البداية) بينحسب مع الدخل، مشان أول الشهر ما يطلع «صرفت أكتر من دخلك»
  const opening = Number(st.settings.openings?.[month]) || 0;
  const net = opening + ms.income - ms.expense;

  if (!expenses.length && ms.income < 0.005 && opening < 0.005) {
    return h('div', { class: 'empty' }, h('p', null, `ما في عمليات بـ ${monthLabel(month)} مشان نعمل تقرير.`));
  }
  let netLabel;
  if (net < 0) netLabel = opening > 0.005 ? 'صرفت أكتر من دخلك ورصيدك بـ' : 'صرفت أكتر من دخلك بـ';
  else netLabel = isCur ? 'لسّا معك من مصاري الشهر' : 'وفّرت من دخلك';
  return group('أرقام الشهر', [
    line('المصروف', fmt(ms.expense), change),
    opening > 0.005 ? line('رصيد بداية', fmt(opening), `الباقي من ${prevName}`) : null,
    line(isCur ? 'الدخل اللي وصل' : 'الدخل', fmt(ms.income), null, 'income'),
    line(netLabel, fmt(Math.abs(net)), isCur && net >= 0 ? 'من رصيد البداية والدخل اللي وصل لهلّق' : null, net < 0 ? 'over' : 'income'),
    days > 0 ? line('معدل الصرف باليوم', fmt(ms.expense / days), `على ${daysText(days)}`) : null,
    biggest ? line('أكبر مصروف', fmt(biggest.usd), [catLabel(bigCat), bigCat?.private ? '' : biggest.note].filter(Boolean).join('، ')) : null,
  ]);
}

function categoryGroup(st, ms, key) {
  const entries = [...ms.byCat.entries()].filter(([, v]) => v > 0.005).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return null;
  const max = entries[0][1];
  const total = ms.expense || 1;
  return group('وين راحت المصاري', entries.map(([id, v]) => {
    const c = st.categories.find((x) => x.id === id);
    const share = Math.round((v / total) * 100);
    const budget = c ? budgetFor(st, c, key) : 0;
    let sub = `${share}% من المصروف`;
    if (budget) sub += `، من ميزانية ${fmt(budget)}`;
    return h('div', { class: 'row' },
      badge(catIcon(c), catTint(c), 40),
      h('span', { class: 'row-main' },
        h('span', { class: 'row-title' }, catLabel(c)),
        bar(v / max),
        h('span', { class: 'row-sub' }, sub)),
      h('span', { class: 'row-end' }, h('span', { class: `amount ${budget && v > budget ? 'over' : ''}`.trim() }, fmt(v))));
  }));
}

/* آخر 6 شهور: عمودين لكل شهر (دخل ومصروف). بالضغط على الشهر بتطلع أرقامه. */
function trendGroup(st, month) {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5));
  const cols = months.map((m) => {
    const s = monthStats(st, m);
    return { m, inc: s.income, exp: s.expense };
  });
  const max = Math.max(...cols.map((c) => Math.max(c.inc, c.exp)));
  if (!(max > 0.005)) return null;
  if (!months.includes(selected)) selected = month;

  const wrap = h('section', { class: 'group' });
  const draw = () => {
    const sel = cols.find((c) => c.m === selected) || cols[cols.length - 1];
    const pct = (v) => `${Math.max(v > 0.005 ? 2 : 0, (v / max) * 100)}%`;
    const plot = h('div', { class: 'trend-plot' },
      h('span', { class: 'trend-max' }, fmt(max)),
      cols.map((c) => h('button', {
        class: 'trend-col', type: 'button', 'aria-pressed': String(c.m === selected),
        'aria-label': `${monthLabel(c.m)}: الدخل ${fmt(c.inc)}، المصروف ${fmt(c.exp)}`,
        onclick: () => { selected = c.m; draw(); },
      },
      h('span', { class: 'tb tb-inc', style: { height: pct(c.inc) } }),
      h('span', { class: 'tb tb-exp', style: { height: pct(c.exp) } }))));
    const labels = h('div', { class: 'trend-labels', 'aria-hidden': 'true' },
      cols.map((c) => h('span', { class: c.m === selected ? 'on' : '' }, SHORT_MONTHS[Number(c.m.slice(5)) - 1])));
    const net = sel.inc - sel.exp;
    fill(wrap, [
      h('div', { class: 'group-head' }, h('h2', null, 'آخر 6 شهور')),
      h('div', { class: 'legend', role: 'list', 'aria-label': 'دليل الألوان' },
        h('span', { role: 'listitem' }, h('i', { class: 'tb-inc', 'aria-hidden': 'true' }), 'الدخل'),
        h('span', { role: 'listitem' }, h('i', { class: 'tb-exp', 'aria-hidden': 'true' }), 'المصروف')),
      h('div', { class: 'trend' }, plot, labels),
      h('p', { class: 'trend-caption' },
        `${monthLabel(sel.m)}: الدخل ${fmt(sel.inc)}، المصروف ${fmt(sel.exp)}، `,
        h('span', { class: net < 0 ? 'bad' : '' }, `الصافي ${fmt(net, 'USD', { sign: true })}`)),
      h('div', { class: 'row-actions' },
        h('button', { class: 'link-btn', type: 'button', 'aria-expanded': String(showTable), onclick: () => { showTable = !showTable; draw(); } },
          showTable ? 'خبّي الجدول' : 'اعرضها كجدول')),
      showTable
        ? h('div', { class: 'rows' }, cols.slice().reverse().map((c) => line(monthLabel(c.m), fmt(c.inc - c.exp, 'USD', { sign: true }),
          `دخل ${fmt(c.inc)}، مصروف ${fmt(c.exp)}`, c.inc - c.exp < 0 ? 'over' : '')))
        : null,
    ]);
  };
  draw();
  return wrap;
}
