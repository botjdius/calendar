import { Alert, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { packBanks } from '../../src/hub';
import { ScrollPad } from '../../src/ScrollPad';
import { StudentFeedbackBox } from '../../src/StudentFeedbackBox';
import { useStore } from '../../src/store';
import { colors } from '../../src/theme';
import { AccountCopy, Screen, SettingsGroup, SettingsRow } from '../../src/ui';
import { WebPushSettings } from '../../src/WebPushSettings';

export default function StudentSettings() {
  const { bank, banks, signOut, deleteMyAccount, sendFeedback } = useStore();
  const bankCount = packBanks(bank, banks).banks.length;

  function confirmLeave() {
    const go = () => {
      deleteMyAccount().catch(() => {});
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('레슨생 계정을 탈퇴할까요?')) go();
      return;
    }
    Alert.alert('탈퇴', '레슨생 계정이 삭제됩니다.', [
      { text: '취소', style: 'cancel' },
      { text: '탈퇴', style: 'destructive', onPress: go },
    ]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Screen title="설정" subtitle="입금 계좌와 익명 피드백, 로그아웃을 모았습니다.">
          <SettingsGroup>
            <SettingsRow first title="입금 계좌" value={`${bankCount}개`}>
              <AccountCopy bank={bank} banks={banks} embedded />
            </SettingsRow>
            <SettingsRow title="익명 피드백 보내기">
              <StudentFeedbackBox onSend={sendFeedback} />
            </SettingsRow>
            <SettingsRow title="푸시 알림">
              <WebPushSettings embedded />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow first title="로그아웃" tone="wine" onPress={() => signOut()} />
            <SettingsRow title="탈퇴" onPress={confirmLeave} />
          </SettingsGroup>
          <ScrollPad />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
