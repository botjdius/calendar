import { Platform } from 'react-native';

// 그래파이트 원고지(시안 09) — 무채색 잉크 단색, 직각, 그림자 없음.
// 키 이름은 기존 코드 호환을 위해 유지(pine=주 포인트, clay=보조, moss=완료, wine=삭제·경고).
export const colors = {
  bg: '#FBFBFA',
  paper: '#FFFFFF',
  ink: '#1F1F1F',
  muted: '#7B7B78',
  line: '#E3E3E0',
  cardLine: '#D9D9D6',
  rule: '#BDBDBA',
  onAccent: '#FFFFFF',
  pine: '#3A3A3A',
  pineSoft: '#F3F3F1',
  clay: '#5C5852',
  claySoft: '#F1EFEC',
  moss: '#56605A',
  mossSoft: '#EFF1EF',
  wine: '#84524C',
  wineSoft: '#F6F0EE',
  blue: '#8C8A84',
  gold: '#9A9488',
  notesBg: '#F7F7F5',
  notesBar: '#3A3A3A',
};

// 제목 글씨(시안 01 린넨 북바인딩) — 고딕 + 왼쪽 3px 책등 세로선.
export const titleBar = {
  borderLeftWidth: 3,
  borderLeftColor: colors.pine,
  paddingLeft: 8,
} as const;

const isAndroid =
  Platform.OS === 'android' ||
  (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

// iPhone keeps extra room above the home indicator; Android has no indicator overlapping the bar.
export const tabBarBottomGap = isAndroid ? 8 : Platform.OS === 'web' ? 30 : 24;

export const radius = {
  sm: 0,
  md: 0,
  lg: 0,
};
