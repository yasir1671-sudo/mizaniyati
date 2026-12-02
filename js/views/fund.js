// صفحة صندوق الادخار: قدّيش فيه، شو حر وشو لكل هدف، وشو دخل وطلع
import { h, icon, fill, openSheet, toast, haptic, segmented, selectButton, amountBox, confirmSheet } from '../ui.js';
import { badge } from '../icons.js';
import { store } from '../store.js';
import { fmt, parseAmount } from '../money.js';
import { currentMonth, monthLabel, todayISO, dayLabel } from '../dates.js';
import { cashMonth, savingsFor } from '../calc.js';
import { group, bar } from '../components.js';
import { fundStatus, fundEntry, removeFundEntry, FUND_KINDS, snapshot, restore } from '../fund.js';
import { openGoalForm } from '../goals.js';
import { offerMonthSavings } from '../salary.js';
import { openSavingsEdit } from './plan.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const fundActions = () => h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'هدف جديد', onclick: () => openGoalForm() }, icon('plus', 20));

export function renderFund({ open }) {
  const st = store.state;
  const key = currentMonth();
  const F = fundStatus(st, key);
  const c = cashMonth(st, todayISO());
  const target = savingsFor(st, key);
  const out = [];

  // الراس: كل الصندوق، والحر، والأهداف
  out.push(h('section', { class: 'fund-hero' },
    h('small', null, 'بالصندوق هلّق'),
    h('strong', { class: 'num' }, fmt(F.total)),
    h('p', null, F.goals.length ? `حر ${fmt(F.free)} · لأهداف ${fmt(F.goalsTotal)}` : `كله حر: ${fmt(F.free)}`),
    h('p', { class: 'fund-note' }, 'المصاري فعلياً بمحافظك، بس محجوزة هون، فما بتنحسب بمصاري الصرف.'),
    h('div', { class: 'fund-btns' },
      h('button', { class: 'btn', type: 'button', onclick: () => openFundMove('in') }, icon('plus', 18), 'حط فيه'),
      h('button', { class: 'btn secondary', type: 'button', disabled: F.free < 0.5 && !F.goals.some((x) => x.saved > 0.5), onclick: () => openFundMove('out') }, 'اسحب'),
      F.goals.length ? h('button', { class: 'btn secondary', type: 'button', onclick: () => openFundMove('alloc') }, 'خصّص') : null)));

  // ادخار الشهر
  const savedNow = r2(target - c.savingsLeft);
  out.push(group(`ادخار ${monthLabel(key, { year: false })}`, [
    h('div', { class: 'row' },
      h('span', { class: 'row-main' },
        h('span', { class: 'row-title' }, target > 0 ? `${fmt(Math.max(0, savedNow))} من ${fmt(target)}` : 'ما في ادخار هالشهر'),
        target > 0 ? bar(Math.max(0, savedNow) / target) : null,
        h('span', { class: 'row-sub wrap' }, target <= 0
          ? 'حدد قدّيش بدك تشيل كل شهر، وبيسألك تحطه بالصندوق لما يوصل الراتب.'
          : c.savingsLeft < 0.5 ? 'انحط كله. برافو!' : 'لما يوصل الراتب بيسألك تحطه هون. أو حطه هلّق.')),
      target > 0 && c.savingsLeft >= 0.5
        ? h('button', { class: 'btn small', type: 'button', onclick: () => offerMonthSavings({ force: true }) }, 'حطه هلّق')
        : h('button', { class: 'btn secondary small', type: 'button', onclick: () => openSavingsEdit(key) }, icon('edit', 15), target > 0 ? 'عدّل' : 'حدد')),
  ], { action: h('span', { class: 'muted small-note' }, 'بيتعدّل من ميزانية الشهر') }));

  if (F.mode === 'separate') out.push(...separateView(st, F));
  else out.push(singleView(st, F));

  // محافظ ادخار قديمة (من قبل الصندوق)
  if (c.savingsHeld > 0.5) out.push(h('p', { class: 'section-note' }, `وكمان عندك ${fmt(c.savingsHeld)} بمحافظ الادخار. هدول ما بينحسبوا بمصاري الصرف كمان.`));

  // شو دخل وطلع
  const hist = F.history.slice(0, 20);
  out.push(group('شو دخل وطلع', hist.length ? hist.map((e) => historyRow(st, e)) : [h('p', { class: 'row-note' }, 'لسّا ما في حركات. أول ما تحط مصاري بالصندوق بتطلع هون.')]));

  // طريقة العرض
  out.push(group('طريقة العرض', [
    h('div', { class: 'row-block' },
      segmented([{ value: 'single', label: 'صندوق واحد مقسوم' }, { value: 'separate', label: 'كل هدف لحاله' }], F.mode, (v) => setFundMode(v), 'طريقة العرض'),
      h('p', { class: 'field-hint' }, F.mode === 'single'
        ? 'رقم واحد بيجمع كل ادخارك، وجوّاه قدّيش حر وقدّيش لكل هدف.'
        : 'كل هدف إله صندوقه ورصيده، والحر بـ «الصندوق العام».')),
  ]));
  return out;
}

export function setFundMode(v) {
  store.update((s) => { s.fund = { ...(s.fund || { log: [] }), mode: v === 'separate' ? 'separate' : 'single' }; });
  haptic('select');
}

function goalSub(x) {
  const g = x.g;
  const parts = [`${fmt(x.saved)} من ${fmt(x.target)}`];
  if (g.deadline) parts.push(`لـ ${monthLabel(g.deadline)}`);
  return parts.join('، ');
}

function singleView(st, F) {
  const rows = [
    h('div', { class: 'row' },
      badge('coins', 'mint', 40),
      h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, 'حر (لسّا ما خصّصته)'), h('span', { class: 'row-sub' }, 'بتسحب منه إذا نقصك شي')),
      h('span', { class: 'row-end' }, h('span', { class: 'amount' }, fmt(F.free)))),
    ...F.goals.map((x) => h('button', { class: 'row', type: 'button', onclick: () => openGoalForm(x.g) },
      badge(x.g.icon || 'target', x.g.kind === 'emergency' ? 'blue' : 'gold', 40),
      h('span', { class: 'row-main' },
        h('span', { class: 'row-title' }, x.g.kind === 'emergency' ? x.g.name : `هدف «${x.g.name}»`),
        x.target > 0 ? bar(x.saved / x.target, 'gold') : null,
        h('span', { class: 'row-sub' }, goalSub(x))),
      h('span', { class: 'row-end' }, h('span', { class: 'amount' }, fmt(x.saved))))),
  ];
  rows.push(h('div', { class: 'row-actions' }, h('button', { class: 'btn secondary small', type: 'button', onclick: () => openGoalForm() }, icon('plus', 16), 'هدف جديد')));
  return group('شو فيه', rows, { action: h('span', { class: 'muted small-note' }, 'كل قرش إله مكان') });
}

function separateView(st, F) {
  const cards = [];
  cards.push(group('الصندوق العام', [
    h('div', { class: 'row' },
      badge('coins', 'mint', 40),
      h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, 'حر'), h('span', { class: 'row-sub' }, 'مش مخصص لهدف')),
      h('span', { class: 'row-end' }, h('span', { class: 'amount' }, fmt(F.free)))),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => openFundMove('in') }, icon('plus', 16), 'حط فيه'),
      h('button', { class: 'btn secondary small', type: 'button', disabled: F.free < 0.5, onclick: () => openFundMove('out') }, 'اسحب')),
  ]));
  for (const x of F.goals) {
    cards.push(group(x.g.name, [
      h('button', { class: 'row', type: 'button', onclick: () => openGoalForm(x.g) },
        badge(x.g.icon || 'target', x.g.kind === 'emergency' ? 'blue' : 'gold', 40),
        h('span', { class: 'row-main' },
          h('span', { class: 'row-title' }, fmt(x.saved)),
          x.target > 0 ? bar(x.saved / x.target, 'gold') : null,
          h('span', { class: 'row-sub' }, goalSub(x))),
        h('span', { class: 'chev' }, icon('chevL', 18))),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn small', type: 'button', onclick: () => openFundMove('in', { goalId: x.g.id }) }, icon('plus', 16), 'حط فيه'),
        h('button', { class: 'btn secondary small', type: 'button', disabled: x.saved < 0.5, onclick: () => openFundMove('out', { goalId: x.g.id }) }, 'اسحب'),
        F.free >= 0.5 ? h('button', { class: 'btn secondary small', type: 'button', onclick: () => openFundMove('alloc', { goalId: x.g.id }) }, 'من العام') : null),
    ]));
  }
  if (!F.goals.length) cards.push(h('div', { class: 'section-actions' }, h('button', { class: 'btn secondary small', type: 'button', onclick: () => openGoalForm() }, icon('plus', 16), 'هدف جديد')));
  return cards;
}

const KIND_LOOK = {
  in: { icon: 'arrowUp', tint: 'mint', sign: 1 },
  goalIn: { icon: 'arrowUp', tint: 'gold', sign: 1 },
  out: { icon: 'arrowDown', tint: 'coral', sign: -1 },
  goalOut: { icon: 'arrowDown', tint: 'coral', sign: -1 },
  alloc: { icon: 'swap', tint: 'gold', sign: 0 },
  unalloc: { icon: 'swap', tint: 'slate', sign: 0 },
};

function historyRow(st, e) {
  const look = KIND_LOOK[e.kind] || KIND_LOOK.in;
  const g = e.goalId ? st.goals.find((x) => x.id === e.goalId) : null;
  let title = e.note || FUND_KINDS[e.kind]?.label || '';
  if (!e.note && g) title = `${FUND_KINDS[e.kind].label} «${g.name}»`;
  const sub = [dayLabel(e.date), g && e.note ? `هدف «${g.name}»` : null].filter(Boolean).join('، ');
  return h('button', { class: 'row', type: 'button', onclick: () => entryMenu(e) },
    badge(look.icon, look.tint, 36),
    h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, title), h('span', { class: 'row-sub' }, sub)),
    h('span', { class: 'row-end' }, h('span', { class: `amount ${look.sign > 0 ? 'income' : ''}`.trim() }, look.sign ? fmt(look.sign * e.usd, 'USD', { sign: true }) : fmt(e.usd))));
}

async function entryMenu(e) {
  if (e.rollover) { toast('هالحركة من توزيع بداية الشهر. عدّلها من ميزانية الشهر ← رصيد بداية.'); return; }
  const ok = await confirmSheet('تحذف هالحركة؟', `${e.note || FUND_KINDS[e.kind]?.label} بـ ${fmt(e.usd)}. الصندوق والهدف بيرجعوا متل ما كانوا قبلها.`, 'احذف');
  if (!ok) return;
  let snap = null;
  store.update((s) => { snap = snapshot(s, ['fund', 'goals']); removeFundEntry(s, e.id); });
  toast('انحذفت الحركة', { action: 'تراجع', onAction: () => store.update((s) => restore(s, snap)) });
}

/*
 * حط / اسحب / خصّص. مع goalId: على هدف معيّن.
 * in: من مصاريك للصندوق (أو للهدف)، out: من الصندوق (أو الهدف) لمصاريك، alloc: من الحر لهدف (أو العكس)
 */
export function openFundMove(kind, { goalId = null, amount = null, onDone = null } = {}) {
  const st = store.state;
  const F = fundStatus(st);
  const c = cashMonth(st, todayISO());
  const goals = st.goals;
  const d = { kind, goalId: goalId || (kind === 'alloc' ? goals[0]?.id : null), dir: 'toGoal', value: amount ? String(amount) : '' };
  const titles = { in: 'حط بالصندوق', out: 'اسحب من الصندوق', alloc: 'خصّص لهدف' };
  openSheet(titles[kind], (body, close) => {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const hint = h('p', { class: 'hint' });
    const amt = amountBox({ value: d.value, label: 'المبلغ بالدولار', autofocus: true, onInput: (v) => { d.value = v; refresh(); } });

    function limit() {
      const g = goals.find((x) => x.id === d.goalId);
      if (d.kind === 'in') return { max: Math.max(0, c.spendable), text: `معك للصرف ${fmt(Math.max(0, c.spendable))}` };
      if (d.kind === 'out') return g ? { max: Number(g.saved) || 0, text: `بالهدف ${fmt(g.saved || 0)}` } : { max: F.free, text: `الحر بالصندوق ${fmt(F.free)}` };
      if (d.dir === 'toGoal') return { max: F.free, text: `الحر بالصندوق ${fmt(F.free)}` };
      return { max: Number(g?.saved) || 0, text: `بالهدف ${fmt(g?.saved || 0)}` };
    }
    function refresh() {
      const L = limit();
      hint.textContent = L.text;
    }
    const goalOpts = goals.map((g) => ({ value: g.id, label: g.name, icon: g.icon || 'target', tint: 'gold' }));
    function render() {
      const where = d.kind === 'alloc'
        ? [segmented([{ value: 'toGoal', label: 'من الحر للهدف' }, { value: 'toFree', label: 'من الهدف للحر' }], d.dir, (v) => { d.dir = v; render(); }, 'الاتجاه'),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'الهدف'), selectButton({ value: d.goalId, options: goalOpts, title: 'الهدف', onChange: (v) => { d.goalId = v; render(); } }))]
        : goals.length ? [h('label', { class: 'field' }, h('span', { class: 'field-label' }, d.kind === 'in' ? 'لوين؟' : 'من وين؟'),
          selectButton({ value: d.goalId || '', options: [{ value: '', label: 'الحر بالصندوق', icon: 'coins', tint: 'mint' }, ...goalOpts], title: d.kind === 'in' ? 'لوين؟' : 'من وين؟', onChange: (v) => { d.goalId = v || null; render(); } }))] : [];
      fill(body, [
        h('div', { class: 'amt-big' }, amt.el),
        hint,
        ...where,
        d.kind === 'in' ? h('p', { class: 'field-hint' }, 'المصاري بتضل بمحفظتك، بس بتنحجز بالصندوق فما بتنصرف بالغلط.') : null,
        d.kind === 'out' ? h('p', { class: 'field-hint' }, 'بترجع لمصاري الصرف، وبتنضاف لمصاري هالشهر.') : null,
        err,
        h('button', { class: 'btn block', type: 'button', onclick: save }, icon('check', 18), titles[d.kind]),
      ]);
      refresh();
    }
    function save() {
      const n = r2(parseAmount(d.value));
      if (!(n > 0)) { err.textContent = 'اكتب المبلغ.'; return; }
      const L = limit();
      if (n > L.max + 0.005) { err.textContent = `أكتر من اللي فيك: ${L.text}.`; return; }
      let k = d.kind;
      if (k === 'in' && d.goalId) k = 'goalIn';
      else if (k === 'out' && d.goalId) k = 'goalOut';
      else if (k === 'alloc' && d.dir === 'toFree') k = 'unalloc';
      if ((k === 'alloc' || k === 'unalloc') && !d.goalId) { err.textContent = 'اختار الهدف.'; return; }
      let snap = null;
      store.update((s) => { snap = snapshot(s, ['fund', 'goals']); fundEntry(s, { kind: k, usd: n, goalId: d.goalId || undefined }); });
      onDone?.();
      close();
      haptic('success');
      const g = goals.find((x) => x.id === d.goalId);
      const msg = {
        in: `انحط ${fmt(n)} بالصندوق`, goalIn: `انحط ${fmt(n)} لهدف «${g?.name}»`, out: `رجع ${fmt(n)} لمصاريك`,
        goalOut: `رجع ${fmt(n)} من «${g?.name}» لمصاريك`, alloc: `انخصّص ${fmt(n)} لـ «${g?.name}»`, unalloc: `رجع ${fmt(n)} للحر`,
      }[k];
      toast(msg, { action: 'تراجع', duration: 6000, onAction: () => store.update((s) => restore(s, snap)) });
    }
    render();
  });
}
