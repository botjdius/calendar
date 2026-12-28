import { Pressable, Text, View } from 'react-native';
import { useStore } from './store';
import { colors, radius } from './theme';

export function SyncStatusBanner() {
  const { syncError, syncRetrying, retrySync, clearSyncError } = useStore();
  if (!syncError) return null;

  return (
    <View
      style={{
        backgroundColor: colors.wineSoft,
        borderBottomWidth: 1,
        borderBottomColor: colors.cardLine,
        paddingHorizontal: 14,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.wine, fontSize: 13, fontWeight: '800' }}>
          클라우드 동기화 실패
        </Text>
        <Text style={{ color: colors.ink, fontSize: 12, marginTop: 2 }}>
          {syncError.message}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Pressable
          onPress={() => void retrySync()}
          disabled={syncRetrying}
          style={{
            backgroundColor: colors.wine,
            borderRadius: radius.sm,
            paddingHorizontal: 10,
            paddingVertical: 6,
            opacity: syncRetrying ? 0.6 : 1,
          }}
        >
          <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '800' }}>
            {syncRetrying ? '재시도 중…' : '다시 시도'}
          </Text>
        </Pressable>
        <Pressable
          onPress={clearSyncError}
          style={{
            paddingHorizontal: 6,
            paddingVertical: 6,
          }}
        >
          <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>닫기</Text>
        </Pressable>
      </View>
    </View>
  );
}
