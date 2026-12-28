import type { MonthlyGoalItem, MonthlyGoalsStore } from './types';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function monthKeyFromIso(iso: string): string {
  const [y, m] = String(iso || '').split('-');
  if (!y || !m) return currentMonthKey();
  return `${y}-${pad(Number(m))}`;
}

export function currentMonthKey(today: string = todayIso()): string {
  return monthKeyFromIso(today);
}

export function nextMonthKey(key: string) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  d.setMonth(d.getMonth() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function previousMonthKey(key: string) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function monthKeyLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  if (!y || !m) return key;
  return `${y}년 ${m}월`;
}

function goalStamp(item: MonthlyGoalItem) {
  return String(item.deletedAt || item.updatedAt || '');
}

function normalizeItem(raw: unknown, monthKey: string): MonthlyGoalItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = String(row.id || '').trim();
  const text = String(row.text || '').trim();
  if (!id || !text) return null;
  const createdMonth = String(row.createdMonth || monthKey).trim() || monthKey;
  const deletedAt = typeof row.deletedAt === 'string' && row.deletedAt.trim() ? row.deletedAt.trim() : undefined;
  return {
    id,
    text,
    checked: Boolean(row.checked),
    createdMonth,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : undefined,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

export function normalizeMonthlyGoalsStore(raw: MonthlyGoalsStore | undefined): MonthlyGoalsStore {
  if (!raw || typeof raw !== 'object') return {};
  const out: MonthlyGoalsStore = {};
  for (const [key, list] of Object.entries(raw)) {
    const monthKey = String(key || '').trim();
    if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
    const items = (Array.isArray(list) ? list : [])
      .map((item) => normalizeItem(item, monthKey))
      .filter((item): item is MonthlyGoalItem => Boolean(item));
    const byId = new Map<string, MonthlyGoalItem>();
    for (const item of items) {
      const prev = byId.get(item.id);
      if (!prev || goalStamp(item) >= goalStamp(prev)) byId.set(item.id, item);
    }
    if (byId.size) out[monthKey] = [...byId.values()];
  }
  return out;
}

function sortedMonthKeys(store: MonthlyGoalsStore) {
  return Object.keys(store).filter((k) => (store[k] || []).some((item) => !item.deletedAt)).sort();
}

export function rollMonthForward(store: MonthlyGoalsStore, fromMonth: string, toMonth: string): MonthlyGoalsStore {
  const from = store[fromMonth] || [];
  if (!from.length) return store;
  const unchecked = from.filter((item) => !item.checked && !item.deletedAt);
  if (!unchecked.length) return store;
  const next = { ...store };
  next[fromMonth] = from.filter((item) => item.checked || Boolean(item.deletedAt));
  if (!next[fromMonth].length) delete next[fromMonth];
  const current = [...(next[toMonth] || [])];
  const ids = new Set(current.map((item) => item.id));
  for (const item of unchecked) {
    if (ids.has(item.id)) continue;
    current.push({ ...item, updatedAt: item.updatedAt || new Date().toISOString() });
    ids.add(item.id);
  }
  next[toMonth] = current;
  return next;
}

export function applyRolloversToMonth(store: MonthlyGoalsStore, targetMonth: string): MonthlyGoalsStore {
  let next = normalizeMonthlyGoalsStore(store);
  const keys = sortedMonthKeys(next);
  if (!keys.length) return next;
  let cursor = keys[0];
  while (cursor < targetMonth) {
    const following = nextMonthKey(cursor);
    next = rollMonthForward(next, cursor, following);
    cursor = following;
  }
  return next;
}

export function prepareMonthlyGoals(
  store: MonthlyGoalsStore | undefined,
  targetMonth: string
): { store: MonthlyGoalsStore; monthItems: MonthlyGoalItem[]; changed: boolean } {
  const normalized = normalizeMonthlyGoalsStore(store);
  const rolled = applyRolloversToMonth(normalized, targetMonth);
  const changed = JSON.stringify(rolled) !== JSON.stringify(normalized);
  return {
    store: rolled,
    monthItems: (rolled[targetMonth] || []).filter((item) => !item.deletedAt),
    changed,
  };
}

export function monthlyGoalsProgress(items: MonthlyGoalItem[]) {
  const active = items.filter((item) => !item.deletedAt);
  const total = active.length;
  const done = active.filter((item) => item.checked).length;
  return { done, total };
}

function mergeGoalItem(a: MonthlyGoalItem, b: MonthlyGoalItem, preferB: boolean): MonthlyGoalItem {
  if (a.deletedAt || b.deletedAt) {
    const delA = String(a.deletedAt || '');
    const delB = String(b.deletedAt || '');
    const deleted = delB >= delA ? b : a;
    const other = deleted === b ? a : b;
    const otherLiveStamp = other.deletedAt ? '' : String(other.updatedAt || '');
    const deletedStamp = String(deleted.deletedAt || deleted.updatedAt || '');
    if (!otherLiveStamp || deletedStamp >= otherLiveStamp) {
      return { ...other, ...deleted, deletedAt: deleted.deletedAt };
    }
    return other;
  }
  const stampA = goalStamp(a);
  const stampB = goalStamp(b);
  if (stampA !== stampB) return stampB >= stampA ? b : a;
  return preferB ? b : a;
}

export function mergeMonthlyGoals(
  a: MonthlyGoalsStore | undefined,
  b: MonthlyGoalsStore | undefined,
  preferB: boolean
): MonthlyGoalsStore {
  const left = normalizeMonthlyGoalsStore(a);
  const right = normalizeMonthlyGoalsStore(b);
  const months = new Set([...Object.keys(left), ...Object.keys(right)]);
  const out: MonthlyGoalsStore = {};
  for (const month of months) {
    const map = new Map<string, MonthlyGoalItem>();
    for (const item of left[month] || []) map.set(item.id, item);
    for (const item of right[month] || []) {
      const prev = map.get(item.id);
      map.set(item.id, prev ? mergeGoalItem(prev, item, preferB) : item);
    }
    if (map.size) out[month] = [...map.values()];
  }
  return out;
}

export function newMonthlyGoalItem(text: string, monthKey: string): MonthlyGoalItem {
  return {
    id: nid(),
    text: text.trim(),
    checked: false,
    createdMonth: monthKey,
    updatedAt: new Date().toISOString(),
  };
}

export function updateMonthlyGoalItems(
  store: MonthlyGoalsStore,
  monthKey: string,
  items: MonthlyGoalItem[]
): MonthlyGoalsStore {
  const next = { ...normalizeMonthlyGoalsStore(store) };
  const cleaned = items
    .map((item) => normalizeItem(item, monthKey))
    .filter((item): item is MonthlyGoalItem => Boolean(item));
  if (cleaned.length) next[monthKey] = cleaned;
  else delete next[monthKey];
  return next;
}

export function toggleMonthlyGoalItem(
  store: MonthlyGoalsStore,
  monthKey: string,
  itemId: string,
  checked: boolean
): MonthlyGoalsStore {
  const stamp = new Date().toISOString();
  const list = store[monthKey] || [];
  return updateMonthlyGoalItems(
    store,
    monthKey,
    list.map((item) => (item.id === itemId ? { ...item, checked, updatedAt: stamp } : item))
  );
}

export function removeMonthlyGoalItem(
  store: MonthlyGoalsStore,
  monthKey: string,
  itemId: string
): MonthlyGoalsStore {
  const stamp = new Date().toISOString();
  const list = store[monthKey] || [];
  return updateMonthlyGoalItems(
    store,
    monthKey,
    list.map((item) => (item.id === itemId ? { ...item, deletedAt: stamp, updatedAt: stamp } : item))
  );
}
