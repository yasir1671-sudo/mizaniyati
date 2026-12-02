// ناقصك؟ غطّيها من: الصندوق، أو خفّف ادخار هالشهر، أو خفّف فئة ثانوية، أو خلّيها
import { h, icon, fill, openSheet, toast, haptic, openPicker } from './ui.js';
import { badge } from './icons.js';
import { store, catLabel, catIcon, catTint } from './store.js';
import { fmt } from './money.js';
import { currentMonth, monthLabel } from './dates.js';
import { budgetFor, savingsFor } from './calc.js';
import { monthGlance } from './monthplan.js';
import { fundFree, fundEntry, snapshot, restore } from './fund.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// الفئات اللي فيك تخفّفها: الثانوية اللي إلها ميزانية، الأكبر أول
function cuttable(st, key) {
  return st.categories
    .filter((c) => c.type === 'expense' && !c.fixed && !c.essential && budgetFor(st, c, key) >= 1)
    .sort((a, b) => budgetFor(st, b, key) - budgetFor(st, a, key));
}

export function openCoverSheet({ key = currentMonth(), pick = null } = {}) {
  const st = store.state;
  const G = monthGlance(st, key);
  const gap = Math.ceil(G.gap * 100) / 100;
  if (gap < 0.5) { toast('ما في نقص هالشهر'); return; }
  const free = fundFree(st);
  const cats = cuttable(st, key);
  const d = { choice: pick, catId: cats[0]?.id || null };

  const options = () => {
    const s = store.state;
    const list = [];
    if (free >= 1) {
      const amt = Math.min(gap, free);
      list.push({ id: 'fund', iconName: 'coins', tint: 'mint', title: 'من صندوق الادخار', sub: amt < gap ? `فيه ${fmt(free)} حر، بيغطّي ${fmt(amt)} بس` : `فيه ${fmt(free)} حر، بيبقى ${fmt(free - amt)}`, amt, cta: `غطّي ${fmt(amt)} من الصندوق` });
    }
    if (G.savings >= 1) {
      const amt = Math.min(gap, G.savings);
      list.push({ id: 'savings', iconName: 'arrowDown', tint: 'gold', title: 'خفّف ادخار هالشهر', sub: `${fmt(G.savings)} ← ${fmt(G.savings - amt)}، لهالشهر بس`, amt, cta: `خلّي الادخار ${fmt(G.savings - amt)} هالشهر` });
    }
    const c = s.categories.find((x) => x.id === d.catId);
    if (c) {
      const b = budgetFor(s, c, key);
      const amt = Math.min(gap, b);
      list.push({ id: 'category', iconName: catIcon(c), tint: catTint(c), title: 'خفّف فئة ثانوية', sub: `${catLabel(c)} ${fmt(b)} ← ${fmt(b - amt)}، لهالشهر بس`, amt, cta: `خفّف ${catLabel(c)} لـ ${fmt(b - amt)}`, change: cats.length > 1 });
    }
    list.push({ id: 'leave', iconName: 'info', tint: 'slate', title: 'خلّيها هيك', sub: 'الفئات بتضل أكتر من المصاري، فانتبه وانت عم تصرف', amt: 0, cta: 'خلّيها هيك' });
    return list;
  };

  openSheet(`ناقصك ${fmt(gap)}: غطّيها من…`, (body, close) => {
    function render() {
      const list = options();
      if (!list.some((o) => o.id === d.choice)) d.choice = list[0].id;
      const cur = list.find((o) => o.id === d.choice);
      fill(body, [
        h('p', { class: 'hint' }, `ميزانية الفئات ${fmt(G.catsTotal)}، والمصاري للمصاريف ${fmt(G.forExpenses)}.`),
        h('div', { class: 'opt-list' }, list.map((o) => h('div', {
          class: `opt-row${o.id === d.choice ? ' on' : ''}`, role: 'button', tabindex: '0', 'aria-pressed': String(o.id === d.choice),
          onclick: () => { haptic('select'); d.choice = o.id; render(); },
        },
        h('span', { class: 'opt-dot' }),
        badge(o.iconName, o.tint, 38),
        h('span', { class: 'row-main' }, h('b', null, o.title), h('span', { class: 'row-sub wrap' }, o.sub)),
        o.change ? h('button', {
          class: 'link-btn', type: 'button',
          onclick: (e) => {
            e.stopPropagation();
            openPicker({
              title: 'أي فئة؟', value: d.catId,
              options: cats.map((x) => ({ value: x.id, label: catLabel(x), sub: `ميزانيتها ${fmt(budgetFor(store.state, x, key))}`, icon: catIcon(x), tint: catTint(x) })),
              onPick: (v) => { d.catId = v; d.choice = 'category'; render(); },
            });
          },
        }, 'غيّر') : null))),
        h('button', { class: 'btn block', type: 'button', onclick: () => apply(cur) }, cur.cta),
        cur.id !== 'leave' ? h('p', { class: 'field-hint center' }, 'وبعدها بيطلع «تراجع» إذا غيّرت رأيك.') : null,
      ]);
    }

    function apply(o) {
      if (o.id === 'leave') { close(); return; }
      let snap = null;
      store.update((s) => {
        snap = snapshot(s, ['settings', 'fund', 'goals', 'categories']);
        if (o.id === 'fund') {
          fundEntry(s, { kind: 'out', usd: o.amt, cover: key, note: `غطّيت نقص ${monthLabel(key, { year: false })}` });
        } else if (o.id === 'savings') {
          s.settings.monthSavings = { ...(s.settings.monthSavings || {}), [key]: r2(savingsFor(s, key) - o.amt) };
        } else if (o.id === 'category') {
          // ميزانية لهالشهر بس: كل الفئات متل ما هي، إلا هالفئة
          const prev = s.settings.monthBudgets?.[key] || {};
          const next = { ...prev, _kind: prev._kind || 'cover', _cats: [...new Set([...(prev._cats || []), d.catId])] };
          for (const c of s.categories) if (c.type === 'expense' && next[c.id] == null) next[c.id] = budgetFor(s, c, key);
          const c = s.categories.find((x) => x.id === d.catId);
          next[d.catId] = Math.max(0, r2(budgetFor(s, c, key) - o.amt));
          s.settings.monthBudgets = { ...(s.settings.monthBudgets || {}), [key]: next };
        }
      });
      close();
      haptic('success');
      toast(o.id === 'fund' ? `انغطّى ${fmt(o.amt)} من الصندوق` : 'انغطّى النقص', { action: 'تراجع', duration: 6000, onAction: () => store.update((s) => restore(s, snap)) });
    }

    render();
  });
}

export { icon };
