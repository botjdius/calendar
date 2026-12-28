import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useStore } from './store';
import { syncWebPushIfAllowed } from './webPush';

export function WebPushListener() {
  const { ready, user, hubUrl, persistPushSubscription } = useStore();

  useEffect(() => {
    if (Platform.OS !== 'web' || !ready || !user) return;
    void syncWebPushIfAllowed({
      hubBase: hubUrl,
      uid: user.uid,
      role: user.role,
      studentId: user.studentId,
      persistSubscription: persistPushSubscription,
    });
  }, [ready, user?.uid, user?.role, user?.studentId, hubUrl, persistPushSubscription]);

  return null;
}
