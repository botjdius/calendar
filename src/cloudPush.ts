import { pushGate, pushUrl, vapidPublicKey } from './config';
import type { PushAudience, PushSubscriptionRecord } from './pushStore';

export type CloudPushPayload = {
  audience: PushAudience;
  uid?: string;
  studentId?: string;
  studentIds?: string[];
  linkedUids?: string[];
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

function headers() {
  return {
    'Content-Type': 'application/json',
    'X-Push-Gate': pushGate,
  };
}

async function readError(res: Response, fallback: string) {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export function cloudPushConfigured() {
  return Boolean(pushUrl);
}

export async function fetchCloudVapidPublicKey() {
  if (vapidPublicKey) return vapidPublicKey;
  if (!pushUrl) return '';
  try {
    const res = await fetch(`${pushUrl}/vapid`);
    const data = (await res.json()) as { publicKey?: string };
    return String(data.publicKey || '');
  } catch {
    return '';
  }
}

export async function saveCloudPushSubscription(record: PushSubscriptionRecord) {
  if (!pushUrl) return false;
  const res = await fetch(`${pushUrl}/subscribe`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ gate: pushGate, ...record }),
  });
  if (!res.ok) {
    const msg = await readError(res, '푸시 구독을 클라우드에 저장하지 못했습니다.');
    console.warn(`[cloudPush] /subscribe HTTP ${res.status}:`, msg);
    throw new Error(msg);
  }
  return true;
}

export async function requestCloudPushTest(uid: string) {
  if (!pushUrl) throw new Error('푸시 서버가 아직 연결되지 않았습니다.');
  const res = await fetch(`${pushUrl}/test`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ gate: pushGate, uid }),
  });
  if (!res.ok) throw new Error(await readError(res, '테스트 알림을 보내지 못했습니다.'));
}

export async function notifyCloudPush(payload: CloudPushPayload) {
  if (!pushUrl) return false;
  try {
    const res = await fetch(`${pushUrl}/notify`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ gate: pushGate, ...payload }),
    });
    if (!res.ok) {
      console.error(`[cloudPush] /notify HTTP ${res.status}:`, await readError(res, 'push failed'));
    }
    return res.ok;
  } catch (err) {
    console.error('[cloudPush] /notify network error:', err);
    return false;
  }
}

export async function sendCloudPush(payload: CloudPushPayload) {
  if (!pushUrl) throw new Error('푸시 서버가 아직 연결되지 않았습니다.');
  const res = await fetch(`${pushUrl}/notify`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ gate: pushGate, ...payload }),
  });
  if (!res.ok) {
    const msg = await readError(res, '공지사항을 보내지 못했습니다.');
    console.error(`[cloudPush] sendCloudPush HTTP ${res.status}:`, msg);
    throw new Error(msg);
  }
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    sent?: number;
    matched?: number;
    total?: number;
    failed?: number;
    gone?: number;
  };
  const sent = Number(data.sent || 0);
  const failed = Number(data.failed || 0);
  const gone = Number(data.gone || 0);
  const matched = Number(data.matched || 0);
  const total = Number(data.total || 0);
  console.info('[cloudPush] /notify response:', {
    status: res.status,
    ...data,
    sent,
    failed,
    gone,
    matched,
    total,
    studentIds: payload.studentIds?.length || 0,
    linkedUids: payload.linkedUids?.length || 0,
  });
  return { sent, failed, gone, matched, total };
}
