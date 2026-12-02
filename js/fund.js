// صندوق الادخار: كل قرش إله مكان. المصاري فعلياً بمحافظك، بس محجوزة هون فما بتنصرف
import { uid } from './store.js';
import { todayISO } from './dates.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/*
 * أنواع الحركات وأثرها:
 * free = الحر بالصندوق، goal = رصيد الهدف (goal.saved)، held = المحجوز من المحافظ العادية
 */
export const FUND_KINDS = {
  in: { free: 1, held: 1, label: 'حطيت بالصندوق' },
  out: { free: -1, held: -1, label: 'سحبت من الصندوق' },
  alloc: { free: -1, goal: 1, label: 'خصّصت لهدف' },
  unalloc: { free: 1, goal: -1, label: 'رجّعت من هدف للحر' },
  goalIn: { goal: 1, held: 1, label: 'حطيت بهدف' },
  goalOut: { goal: -1, held: -1, label: 'سحبت من هدف' },
};

const log = (state) => (state.fund && Array.isArray(state.fund.log) ? state.fund.log : []);
const sumBy = (state, field, pred = () => true) => r2(log(state).reduce((s, e) => s + (pred(e) ? (FUND_KINDS[e.kind]?.[field] || 0) * (Number(e.usd) || 0) : 0), 0));

// المحجوز من المحافظ العادية (بينطرح من «معك للصرف»)
export function fundHeld(state, before = null) {
  return sumBy(state, 'held', (e) => !before || e.date < before);
}
export function fundFree(state) {
  return sumBy(state, 'free');
}
export const fundMode = (state) => (state.fund?.mode === 'separate' ? 'separate' : 'single');

// ادخار الشهر اللي انحط فعلاً بالصندوق
export function monthSaved(state, key) {
  return r2(log(state).filter((e) => e.monthly && e.month === key && FUND_KINDS[e.kind]?.held > 0).reduce((s, e) => s + (Number(e.usd) || 0), 0));
}

// حركات الصندوق بهالشهر اللي بتأثر على مصاري الشهر: سحب لمصاريك (+)، أو حطيت زيادة عن ادخار الشهر (−)
export function fundFlowsFor(state, key) {
  let fromFund = 0;
  let toFund = 0;
  for (const e of log(state)) {
    if (!String(e.date || '').startsWith(key) || e.rollover) continue;
    const k = FUND_KINDS[e.kind];
    if (!k?.held) continue;
    if (k.held < 0) fromFund += Number(e.usd) || 0;
    else if (!e.monthly) toFund += Number(e.usd) || 0;
  }
  return { fromFund: r2(fromFund), toFund: r2(toFund) };
}

export function fundStatus(state, key = todayISO().slice(0, 7)) {
  const free = fundFree(state);
  const goals = (state.goals || []).map((g) => ({ g, saved: r2(g.saved), target: Number(g.target) || 0 }));
  const goalsTotal = r2(goals.reduce((s, x) => s + x.saved, 0));
  const history = [...log(state)].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  return {
    free, goals, goalsTotal, total: r2(free + goalsTotal), held: fundHeld(state),
    saved: monthSaved(state, key), mode: fundMode(state), history,
  };
}

// حركة جديدة (جوّا store.update). الهدف بيتعدّل معها مشان التراجع يرجّع كل شي
export function fundEntry(s, e) {
  if (!s.fund || !Array.isArray(s.fund.log)) s.fund = { log: [], mode: s.fund?.mode || 'single' };
  const entry = { id: uid('fund'), date: todayISO(), createdAt: Date.now(), ...e, usd: r2(e.usd) };
  const k = FUND_KINDS[entry.kind];
  if (!k || !(entry.usd > 0)) return null;
  if (k.goal) {
    const g = (s.goals || []).find((x) => x.id === entry.goalId);
    if (!g) return null;
    g.saved = Math.max(0, r2((Number(g.saved) || 0) + k.goal * entry.usd));
  }
  s.fund.log.push(entry);
  return entry;
}

export function removeFundEntry(s, id) {
  const i = (s.fund?.log || []).findIndex((e) => e.id === id);
  if (i < 0) return;
  const e = s.fund.log[i];
  const k = FUND_KINDS[e.kind];
  if (k?.goal) {
    const g = (s.goals || []).find((x) => x.id === e.goalId);
    if (g) g.saved = Math.max(0, r2((Number(g.saved) || 0) - k.goal * e.usd));
  }
  s.fund.log.splice(i, 1);
}

// نسخة من الأجزاء اللي بتتغيّر، مشان «تراجع» يرجّعها متل ما كانت
export function snapshot(s, keys = ['settings', 'fund', 'goals', 'categories']) {
  return Object.fromEntries(keys.map((k) => [k, JSON.parse(JSON.stringify(s[k] ?? null))]));
}
export function restore(s, snap) {
  for (const [k, v] of Object.entries(snap)) {
    if (k === 'settings') s.settings = { ...v, ai: s.settings.ai };
    else s[k] = v;
  }
}
