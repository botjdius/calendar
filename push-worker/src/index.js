import { buildPushPayload } from '@block65/webcrypto-web-push';

const STUDIO_KV_KEY = 'studio:sync';
const PUSH_KV_KEY = 'push:subs';
const REQUEST_RANK = { withdrawn: 0, declined: 0, pending: 1, accepted: 2 };

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Push-Gate',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(),
    },
  });
}

function cors() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

function getKv(env) {
  return env.STUDIO_KV || env.PUSH_SUBS || null;
}

function gateOk(env, req, body) {
  const expected = String(env.PUSH_GATE || '');
  if (!expected) return false;
  const header = req.headers.get('X-Push-Gate') || '';
  const fromBody = body?.gate || '';
  return header === expected || fromBody === expected;
}

function normalizePlatform(platform, endpoint) {
  const p = String(platform || '').trim().toLowerCase();
  if (p === 'ios' || p === 'android' || p === 'web') return p;
  if (/web\.push\.apple\.com/i.test(String(endpoint || ''))) return 'ios';
  if (/fcm\.googleapis\.com/i.test(String(endpoint || ''))) return 'android';
  return 'web';
}

function normalizePushSubscription(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const subscription = item.subscription;
  const endpoint = String(subscription?.endpoint || item.endpoint || '');
  if (!endpoint.startsWith('https://') || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return null;
  const platform = normalizePlatform(item.platform, endpoint);
  return {
    uid: String(item.uid || ''),
    role: item.role === 'instructor' ? 'instructor' : 'student',
    studentId: item.studentId ? String(item.studentId) : undefined,
    platform,
    endpoint,
    subscription: {
      endpoint,
      expirationTime: subscription.expirationTime ?? null,
      keys: {
        p256dh: String(subscription.keys.p256dh),
        auth: String(subscription.keys.auth),
      },
    },
    updatedAt: String(item.updatedAt || new Date().toISOString()),
  };
}

function subscriptionKey(item) {
  if (item.uid) return `${item.uid}::${item.platform || 'web'}::${item.endpoint}`;
  return item.endpoint;
}

function mergePushSubscriptions(current, incoming) {
  const map = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    const next = normalizePushSubscription(item);
    if (!next) continue;
    const key = subscriptionKey(next);
    const prev = map.get(key);
    if (!prev || String(next.updatedAt) >= String(prev.updatedAt)) map.set(key, next);
  }
  return [...map.values()];
}

function studentIdSet(input = {}) {
  const ids = new Set();
  if (input.studentId) ids.add(String(input.studentId));
  for (const id of input.studentIds || []) {
    if (id) ids.add(String(id));
  }
  return ids;
}

function uidSet(input = {}) {
  const ids = new Set();
  if (input.uid) ids.add(String(input.uid));
  if (input.linkedUid) ids.add(String(input.linkedUid));
  for (const id of input.linkedUids || []) {
    if (id) ids.add(String(id));
  }
  return ids;
}

function matchPushSubscriptions(list, input = {}) {
  const rows = list || [];
  if (input.audience === 'instructors') return rows.filter((item) => item.role === 'instructor');
  if (input.audience === 'uid') return rows.filter((item) => item.uid && item.uid === input.uid);
  const ids = studentIdSet(input);
  const uids = uidSet(input);
  return rows.filter(
    (item) => (item.studentId && ids.has(item.studentId)) || (item.uid && uids.has(item.uid))
  );
}

function mergeStringIds(a, b) {
  return [...new Set([...(a || []), ...(b || [])].map((v) => String(v || '').trim()).filter(Boolean))];
}

function dropByIds(list, removedIds) {
  const drop = new Set(removedIds || []);
  return (list || []).filter((item) => item?.id && !drop.has(item.id));
}

function mergeById(current, incoming, incomingNewer) {
  const map = new Map();
  for (const item of current || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incoming || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev || incomingNewer) map.set(item.id, item);
  }
  return [...map.values()];
}

function mergeAnnouncements(current, incoming, incomingNewer) {
  const map = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      continue;
    }
    if (prev.deletedAt || item.deletedAt) {
      const deleted = String(item.deletedAt || '') >= String(prev.deletedAt || '') ? item : prev;
      map.set(item.id, { ...(incomingNewer ? item : prev), ...deleted, deletedAt: deleted.deletedAt });
      continue;
    }
    if (incomingNewer) map.set(item.id, item);
  }
  return [...map.values()];
}

function mergeRequests(current, incoming) {
  const map = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      continue;
    }
    const prevStamp = String(prev.updatedAt || prev.createdAt || '');
    const nextStamp = String(item.updatedAt || item.createdAt || '');
    if (prevStamp !== nextStamp) {
      map.set(item.id, nextStamp >= prevStamp ? item : prev);
      continue;
    }
    const prevRank = REQUEST_RANK[prev.status] ?? 0;
    const nextRank = REQUEST_RANK[item.status] ?? 0;
    if (nextRank !== prevRank) {
      map.set(item.id, nextRank > prevRank ? item : prev);
    } else {
      map.set(item.id, String(item.createdAt || '') >= String(prev.createdAt || '') ? item : prev);
    }
  }
  return [...map.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function mergeFeedback(current, incoming) {
  const map = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    if (!item?.id || !item?.body) continue;
    const prev = map.get(item.id);
    if (!prev || String(item.createdAt || '') >= String(prev.createdAt || '')) {
      map.set(item.id, item);
    }
  }
  return [...map.values()].sort(
    (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.id.localeCompare(a.id)
  );
}

function mergeRemovedStudents(a, b) {
  const map = new Map();
  for (const item of [...(a || []), ...(b || [])]) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    const prev = map.get(id);
    if (!prev || String(item.removedAt || '') >= String(prev.removedAt || '')) {
      map.set(id, { ...item, id });
    }
  }
  return [...map.values()];
}

function mergeSessionText(newerText, olderText, newerUpd, olderUpd, newerDel, olderDel) {
  const nText = String(newerText || '');
  const oText = String(olderText || '');
  const nDel = String(newerDel || '');
  const oDel = String(olderDel || '');
  const nUpd = String(newerUpd || '');
  const oUpd = String(olderUpd || '');
  if (nDel || oDel) {
    const delStamp = nDel >= oDel ? nDel : oDel;
    const liveStamp = nDel >= oDel ? (oDel ? '' : oUpd) : (nDel ? '' : nUpd);
    if (!liveStamp || delStamp >= liveStamp) {
      return { text: '', updatedAt: delStamp, deletedAt: delStamp };
    }
    return { text: nDel >= oDel ? oText : nText, updatedAt: liveStamp, deletedAt: undefined };
  }
  if (nText && oText && nUpd && oUpd && nUpd !== oUpd) {
    return nUpd >= oUpd ? { text: nText, updatedAt: nUpd } : { text: oText, updatedAt: oUpd };
  }
  if (nText) return { text: nText, updatedAt: nUpd || oUpd || undefined };
  if (oText) return { text: oText, updatedAt: oUpd || nUpd || undefined };
  return { text: '', updatedAt: nUpd || oUpd || undefined };
}

function mergePayments(preferred, other, preferIncoming) {
  const map = new Map();
  for (const p of other || []) {
    if (p && Number.isInteger(p.pack)) map.set(p.pack, p);
  }
  for (const p of preferred || []) {
    if (!p || !Number.isInteger(p.pack)) continue;
    const prev = map.get(p.pack);
    if (!prev) {
      map.set(p.pack, p);
      continue;
    }
    const pStamp = String(p.updatedAt || p.paidAt || '');
    const prevStamp = String(prev.updatedAt || prev.paidAt || '');
    if (pStamp !== prevStamp) {
      map.set(p.pack, pStamp >= prevStamp ? p : prev);
    } else if (p.paid !== prev.paid) {
      if (preferIncoming) map.set(p.pack, p);
    } else {
      map.set(p.pack, preferIncoming ? p : prev);
    }
  }
  return [...map.values()].sort((a, b) => a.pack - b.pack);
}

function mergeGoalItem(a, b, preferB) {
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
  const stampA = String(a.updatedAt || '');
  const stampB = String(b.updatedAt || '');
  if (stampA !== stampB) return stampB >= stampA ? b : a;
  return preferB ? b : a;
}

function mergeMonthlyGoals(a, b, preferB) {
  const left = a && typeof a === 'object' ? a : {};
  const right = b && typeof b === 'object' ? b : {};
  const months = new Set([...Object.keys(left), ...Object.keys(right)]);
  const out = {};
  for (const month of months) {
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const map = new Map();
    for (const item of Array.isArray(left[month]) ? left[month] : []) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of Array.isArray(right[month]) ? right[month] : []) {
      if (!item?.id) continue;
      const prev = map.get(item.id);
      map.set(item.id, prev ? mergeGoalItem(prev, item, preferB) : item);
    }
    if (map.size) out[month] = [...map.values()];
  }
  return out;
}

function mergeStudent(prev, incoming, incomingNewer) {
  const removedSessionIds = mergeStringIds(prev.removedSessionIds, incoming.removedSessionIds);
  const removedSet = new Set(removedSessionIds);
  const sessions = new Map();
  for (const s of prev.sessions || []) {
    if (s?.id && !removedSet.has(s.id)) sessions.set(s.id, s);
  }
  for (const s of incoming.sessions || []) {
    if (!s?.id || removedSet.has(s.id)) continue;
    const older = sessions.get(s.id);
    if (!older) {
      sessions.set(s.id, s);
      continue;
    }
    const sStamp = String(s.updatedAt || '');
    const oStamp = String(older.updatedAt || '');
    const incomingWins = sStamp !== oStamp ? sStamp >= oStamp : incomingNewer;
    const newer = incomingWins ? s : older;
    const other = incomingWins ? older : s;
    const removedAttachmentIds = mergeStringIds(newer.removedAttachmentIds, other.removedAttachmentIds);
    const removedAttSet = new Set(removedAttachmentIds);
    const attMap = new Map();
    for (const f of [...(other.attachments || []), ...(newer.attachments || [])]) {
      if (f?.id && !removedAttSet.has(f.id)) attMap.set(f.id, f);
    }
    const mergedNote = mergeSessionText(
      newer.note,
      other.note,
      newer.noteUpdatedAt || newer.updatedAt,
      other.noteUpdatedAt || other.updatedAt,
      newer.noteDeletedAt,
      other.noteDeletedAt
    );
    const mergedStudentNote = mergeSessionText(
      newer.studentNote,
      other.studentNote,
      newer.studentNoteUpdatedAt || newer.updatedAt,
      other.studentNoteUpdatedAt || other.updatedAt,
      newer.studentNoteDeletedAt,
      other.studentNoteDeletedAt
    );
    const mergedSession = {
      ...other,
      ...newer,
      note: mergedNote.text,
      noteUpdatedAt: mergedNote.updatedAt,
      noteDeletedAt: mergedNote.deletedAt,
      studentNote: mergedStudentNote.text,
      studentNoteUpdatedAt: mergedStudentNote.updatedAt,
      studentNoteDeletedAt: mergedStudentNote.deletedAt,
      checklistChecked:
        newer.checklistChecked !== undefined
          ? newer.checklistChecked
          : other.checklistChecked !== undefined
            ? other.checklistChecked
            : [],
      attachments: [...attMap.values()],
      makeup: incomingWins
        ? s.makeup !== undefined
          ? s.makeup
          : older.makeup
        : older.makeup !== undefined
          ? older.makeup
          : s.makeup,
      updatedAt: sStamp || oStamp || undefined,
    };
    if (!mergedSession.noteDeletedAt) delete mergedSession.noteDeletedAt;
    if (!mergedSession.studentNoteDeletedAt) delete mergedSession.studentNoteDeletedAt;
    if (removedAttachmentIds.length) mergedSession.removedAttachmentIds = removedAttachmentIds;
    else delete mergedSession.removedAttachmentIds;
    sessions.set(s.id, mergedSession);
  }
  const preferred = incomingNewer ? incoming : prev;
  const other = incomingNewer ? prev : incoming;
  const payments = mergePayments(preferred.payments, other.payments, incomingNewer);
  const monthlyGoals = mergeMonthlyGoals(preferred.monthlyGoals, other.monthlyGoals, incomingNewer);
  return {
    ...other,
    ...preferred,
    linkedUid: preferred.linkedUid || other.linkedUid,
    joinCode: preferred.joinCode || other.joinCode,
    payments,
    sessions: [...sessions.values()],
    removedSessionIds,
    ...(Object.keys(monthlyGoals).length ? { monthlyGoals } : {}),
  };
}

function mergeStudentsWorker(current, incoming, incomingNewer) {
  const map = new Map();
  for (const s of current || []) {
    if (s?.id) map.set(s.id, s);
  }
  for (const s of incoming || []) {
    if (!s?.id) continue;
    const prev = map.get(s.id);
    map.set(s.id, prev ? mergeStudent(prev, s, incomingNewer) : s);
  }
  return [...map.values()];
}

function nonEmptyBank(b) {
  return b && typeof b === 'object' && (String(b.bankName || '').trim() || String(b.accountNumber || '').trim() || String(b.accountHolder || '').trim());
}

function packBanksWorker(bank, banks) {
  const raw = Array.isArray(banks) ? banks : nonEmptyBank(bank) ? [bank] : [];
  const list = raw.filter(nonEmptyBank).slice(0, 2);
  return {
    banks: list,
    bank: list[0] || { id: '', bankName: '', accountNumber: '', accountHolder: '' },
  };
}

function mergeBanksWorker(preferred, fallback) {
  const pref = packBanksWorker(preferred?.bank, preferred?.banks);
  const fall = packBanksWorker(fallback?.bank, fallback?.banks);
  const prefStamp = String(preferred?.banksUpdatedAt || '');
  const fallStamp = String(fallback?.banksUpdatedAt || '');
  if (prefStamp || fallStamp) {
    const winner = prefStamp >= fallStamp ? pref : fall;
    const loser = prefStamp >= fallStamp ? fall : pref;
    const banksUpdatedAt = prefStamp >= fallStamp ? prefStamp : fallStamp;
    if (winner.banks.length || (prefStamp && prefStamp >= fallStamp)) {
      return { ...winner, banksUpdatedAt };
    }
    return { ...loser, banksUpdatedAt };
  }
  if (pref.banks.length) return pref;
  return fall;
}

function accountKeyWorker(account) {
  if (!account || typeof account !== 'object') return '';
  if (account.uid) return String(account.uid);
  if (account.studentId) return `student:${account.studentId}`;
  return `${account.role || 'user'}:${String(account.name || '').trim().toLowerCase()}`;
}

function mergeAccountsWorker(current, incoming, incomingNewer) {
  const map = new Map();
  const take = (list, prefer) => {
    for (const account of list || []) {
      const key = accountKeyWorker(account);
      if (!key) continue;
      const prev = map.get(key);
      if (account.role === 'instructor') {
        if (!prev) {
          map.set(key, {
            uid: account.uid,
            name: account.name,
            role: 'instructor',
            password: '',
            passwordHash: account.passwordHash || '',
          });
        } else {
          map.set(key, {
            uid: account.uid || prev.uid,
            name: prefer && account.name ? account.name : prev.name,
            role: 'instructor',
            password: '',
            passwordHash: account.passwordHash || prev.passwordHash || '',
          });
        }
        continue;
      }
      if (!prev || prefer) map.set(key, { ...account, role: 'student' });
    }
  };
  take(current, false);
  take(incoming, incomingNewer);
  return [...map.values()];
}

export function mergeStudio(current, incoming) {
  if (!current) return incoming;
  if (!incoming) return current;
  const incomingNewer = (incoming.version || 0) >= (current.version || 0);
  const removedClosureIds = mergeStringIds(current.removedClosureIds, incoming.removedClosureIds);
  const removedOpenSlots = mergeStringIds(current.removedOpenSlots, incoming.removedOpenSlots);
  const removedRequests = mergeStringIds(current.removedRequests, incoming.removedRequests);
  const removedFeedback = mergeStringIds(current.removedFeedback, incoming.removedFeedback);
  const removedStudents = mergeRemovedStudents(current.removedStudents, incoming.removedStudents);
  const removedStudentIds = new Set(removedStudents.map((s) => s.id));

  let students = mergeStudentsWorker(current.students, incoming.students, incomingNewer).filter(
    (s) => s?.id && !removedStudentIds.has(s.id)
  );
  if (incomingNewer && Array.isArray(incoming.students) && incoming.students.length) {
    const incomingIds = new Set(incoming.students.map((s) => s.id));
    students = students.filter((s) => incomingIds.has(s.id));
  }

  const accounts = mergeAccountsWorker(current.accounts, incoming.accounts, incomingNewer);
  const bankMerged = mergeBanksWorker(incomingNewer ? incoming : current, incomingNewer ? current : incoming);

  return {
    version: Math.max(current.version || 0, incoming.version || 0),
    accounts,
    students,
    closures: dropByIds(mergeById(current.closures, incoming.closures, incomingNewer), removedClosureIds),
    openSlots: dropByIds(mergeById(current.openSlots, incoming.openSlots, incomingNewer), removedOpenSlots),
    requests: dropByIds(mergeRequests(current.requests, incoming.requests), removedRequests),
    announcements: mergeAnnouncements(current.announcements, incoming.announcements, incomingNewer),
    feedback: dropByIds(mergeFeedback(current.feedback, incoming.feedback), removedFeedback),
    removedFeedback,
    removedRequests,
    removedOpenSlots,
    removedClosureIds,
    removedStudents,
    ...bankMerged,
  };
}

function rentryText(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.content === 'string') return data.content;
  if (data.content && typeof data.content.text === 'string') return data.content.text;
  return '';
}

async function fetchRentryStudio(env) {
  const id = env.RENTRY_ID || 'jyangjyang-studio';
  const code = env.RENTRY_CODE || 'jyangcloud';
  try {
    const res = await fetch(`https://rentry.co/api/fetch/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `edit_code=${encodeURIComponent(code)}`,
    });
    if (!res.ok) return null;
    const text = rentryText(await res.json());
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function fetchExtendsclass(env) {
  const url = env.CLOUD_URL || 'https://extendsclass.com/api/json-storage/bin/ebefede';
  try {
    const res = await fetch(`${url}?t=${Date.now()}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

async function loadLegacyStudio(env) {
  const [ext, rentry] = await Promise.all([fetchExtendsclass(env), fetchRentryStudio(env)]);
  if (ext && rentry) return mergeStudio(ext, rentry);
  return rentry || ext || null;
}

async function loadStudioFromKv(env) {
  const kv = getKv(env);
  if (!kv) return null;
  const raw = await kv.get(STUDIO_KV_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && !(parsed.accounts || []).some((a) => a?.role === 'instructor')) {
        const legacy = await loadLegacyStudio(env);
        if (legacy && Array.isArray(legacy.accounts) && legacy.accounts.some((a) => a?.role === 'instructor')) {
          const healed = {
            ...parsed,
            accounts: mergeAccountsWorker(legacy.accounts, parsed.accounts, true),
          };
          await kv.put(STUDIO_KV_KEY, JSON.stringify(healed));
          return healed;
        }
      }
      return parsed;
    } catch {
      return null;
    }
  }
  // Auto-seed once from legacy Rentry/Extendsclass when KV is empty.
  const legacy = await loadLegacyStudio(env);
  if (legacy) {
    const { pushSubscriptions, ...studioOnly } = legacy;
    await kv.put(STUDIO_KV_KEY, JSON.stringify(studioOnly));
    if (Array.isArray(pushSubscriptions) && pushSubscriptions.length) {
      const existingSubs = await loadKvSubs(env);
      const mergedSubs = mergePushSubscriptions(existingSubs, pushSubscriptions);
      await kv.put(PUSH_KV_KEY, JSON.stringify(mergedSubs));
    }
    return studioOnly;
  }
  return null;
}

async function saveStudioToKv(env, studio) {
  const kv = getKv(env);
  if (!kv) return false;
  const { pushSubscriptions: _ignored, ...clean } = studio || {};
  await kv.put(STUDIO_KV_KEY, JSON.stringify(clean));
  return true;
}

async function loadKvSubs(env) {
  const kv = getKv(env);
  if (!kv) return [];
  const raw = await kv.get(PUSH_KV_KEY);
  if (!raw) return [];
  try {
    return mergePushSubscriptions([], JSON.parse(raw));
  } catch {
    return [];
  }
}

async function loadPushList(env) {
  const kv = getKv(env);
  if (kv) {
    const subs = await loadKvSubs(env);
    if (subs.length) return subs;
  }
  const [ext, rentry] = await Promise.all([fetchExtendsclass(env), fetchRentryStudio(env)]);
  const seeded = mergePushSubscriptions(ext?.pushSubscriptions, rentry?.pushSubscriptions);
  if (kv && seeded.length) {
    await kv.put(PUSH_KV_KEY, JSON.stringify(seeded));
  }
  return seeded;
}

async function saveKvSubs(env, list) {
  const kv = getKv(env);
  if (!kv) return false;
  await kv.put(PUSH_KV_KEY, JSON.stringify(list));
  return true;
}

function vapid(env) {
  const publicKey = env.VAPID_PUBLIC_KEY || '';
  const privateKey = env.VAPID_PRIVATE_KEY || '';
  if (!publicKey || !privateKey) return null;
  return {
    subject: env.VAPID_SUBJECT || 'mailto:tel9327@gmail.com',
    publicKey,
    privateKey,
  };
}

function pushBody(payload) {
  return JSON.stringify({
    notification: {
      title: payload.title || '쟝쟝',
      body: payload.body || '새 알림이 도착했습니다.',
      icon: '/calendar/icon-192.png',
    },
    data: {
      title: payload.title || '쟝쟝',
      body: payload.body || '새 알림이 도착했습니다.',
      url: payload.url || '/calendar/',
      tag: payload.tag || 'jyang-jyang-message',
    },
    fcmOptions: { link: payload.url || '/calendar/' },
  });
}

async function sendPush(env, targets, payload) {
  const keys = vapid(env);
  if (!keys) return { sent: 0, failed: targets.length, gone: [] };
  const gone = [];
  let sent = 0;
  let failed = 0;
  await Promise.all(
    targets.map(async (item) => {
      try {
        const message = {
          data: pushBody(payload),
          options: { ttl: 86400, urgency: payload.urgency || 'high' },
        };
        const built = await buildPushPayload(message, item.subscription, keys);
        const res = await fetch(item.subscription.endpoint, built);
        if (res.status === 404 || res.status === 410) {
          gone.push(item.endpoint);
          failed += 1;
        } else if (res.ok || res.status === 201) {
          sent += 1;
        } else {
          failed += 1;
          console.log('push-result', res.status);
        }
      } catch {
        failed += 1;
      }
    })
  );
  if (gone.length) {
    const dedicated = await loadKvSubs(env);
    const next = dedicated.filter((item) => !gone.includes(item.endpoint));
    if (next.length !== dedicated.length) await saveKvSubs(env, next);
  }
  return { sent, failed, gone };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return cors();
    const url = new URL(req.url);
    const kv = getKv(env);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return json(200, { ok: true, push: Boolean(vapid(env)), kv: Boolean(kv) });
    }
    if (req.method === 'GET' && url.pathname === '/vapid') {
      return json(200, { publicKey: env.VAPID_PUBLIC_KEY || '', ready: Boolean(vapid(env)) });
    }

    if (req.method === 'GET' && url.pathname === '/sync') {
      if (!gateOk(env, req)) return json(403, { error: '인증 키가 올바르지 않습니다.' });
      if (!kv) return json(500, { error: 'KV 바인딩(STUDIO_KV)이 설정되지 않았습니다.' });
      const studio = await loadStudioFromKv(env);
      return json(200, { ok: true, studio: studio || null });
    }

    let body = {};
    if (req.method === 'POST' || req.method === 'PUT') {
      body = await req.json().catch(() => ({}));
    }
    if ((req.method === 'POST' || req.method === 'PUT') && !gateOk(env, req, body)) {
      return json(403, { error: '푸시/동기화 서버 키가 올바르지 않습니다.' });
    }

    if (req.method === 'PUT' && url.pathname === '/sync') {
      if (!kv) return json(500, { error: 'KV 바인딩(STUDIO_KV)이 설정되지 않았습니다.' });
      const incoming = body?.studio && typeof body.studio === 'object' ? body.studio : body;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        return json(400, { error: '유효한 스튜디오 데이터가 아닙니다.' });
      }
      const current = await loadStudioFromKv(env);
      const merged = mergeStudio(current, incoming);
      await saveStudioToKv(env, merged);
      return json(200, { ok: true, version: merged.version || 0, keys: Object.keys(merged).sort(), studio: merged });
    }

    if (req.method === 'POST' && url.pathname === '/subscribe') {
      const record = normalizePushSubscription({ ...body, updatedAt: new Date().toISOString() });
      if (!record || !record.uid) return json(400, { error: '이 브라우저의 푸시 구독을 저장하지 못했습니다.' });
      const current = await loadPushList(env);
      const next = mergePushSubscriptions(current, [record]);
      const ok = await saveKvSubs(env, next);
      if (!ok) return json(502, { error: '푸시 구독을 KV에 저장하지 못했습니다.' });
      return json(200, { ok: true, push: true, total: next.length });
    }

    if (req.method === 'POST' && url.pathname === '/unsubscribe') {
      const endpoint = body.subscription?.endpoint || body.endpoint;
      const current = await loadPushList(env);
      const next = current.filter((item) => {
        if (endpoint && item.endpoint === endpoint) return false;
        if (body.uid && !endpoint && item.uid === body.uid) return false;
        return true;
      });
      await saveKvSubs(env, next);
      return json(200, { ok: true, total: next.length });
    }

    if (req.method === 'POST' && url.pathname === '/test') {
      const uid = String(body.uid || '');
      if (!uid) return json(400, { error: '로그인한 뒤 테스트 알림을 보낼 수 있습니다.' });
      const list = await loadPushList(env);
      const targets = matchPushSubscriptions(list, { audience: 'uid', uid });
      const result = await sendPush(env, targets, {
        title: '쟝쟝 알림 테스트',
        body: '앱을 닫아도 이 알림이 오면 맥이 꺼져 있어도 푸시가 연결된 것입니다.',
        url: '/calendar/',
        tag: 'jyang-jyang-test',
      });
      if (!result.sent) {
        return json(400, {
          error: targets.length
            ? '푸시 서버가 이 기기로 보내지 못했습니다. 알림 켜기를 다시 눌러 주세요.'
            : '이 기기의 푸시 구독이 없습니다. 알림 켜기를 다시 눌러 주세요.',
          matched: targets.length,
          failed: result.failed,
          gone: result.gone.length,
          total: list.length,
        });
      }
      return json(200, {
        ok: true,
        sent: result.sent,
        failed: result.failed,
        gone: result.gone.length,
        matched: targets.length,
        total: list.length,
      });
    }

    if (req.method === 'POST' && url.pathname === '/notify') {
      const list = await loadPushList(env);
      const targets = matchPushSubscriptions(list, {
        audience: body.audience || 'instructors',
        uid: body.uid,
        studentId: body.studentId,
        studentIds: body.studentIds,
        linkedUid: body.linkedUid,
        linkedUids: body.linkedUids,
      });
      const result = await sendPush(env, targets, {
        title: body.title || '쟝쟝',
        body: body.body || '새 알림이 도착했습니다.',
        url: body.url || '/calendar/',
        tag: body.tag || 'jyang-jyang-message',
      });
      return json(200, {
        ok: true,
        sent: result.sent,
        failed: result.failed,
        gone: result.gone.length,
        matched: targets.length,
        total: list.length,
      });
    }

    return json(404, { error: 'not found' });
  },
};
