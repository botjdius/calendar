import { Platform } from 'react-native';

// 포그 & 유칼립투스(시안 04) — 무테 카드(#FAFBFA) + 안개 그린그레이 배경(#F2F4F3), 그림자 없음.
// 달력 점 구분: 휴강(wine #B84A42) · 빈시간(gold #C48A3A) · 보강(blue #457399) · 레슨(pine #3E5C50).
export const colors = {
  bg: '#F2F4F3',
  paper: '#FAFBFA',
  ink: '#22302B',
  muted: '#75837D',
  line: '#E2E7E4',
  cardLine: '#E2E7E4',
  rule: '#D5DDD9',
  onAccent: '#FAFBFA',
  pine: '#3E5C50',
  pineSoft: '#E9EEEB',
  clay: '#8F6A52',
  claySoft: '#F2ECE7',
  moss: '#4D7B5C',
  mossSoft: '#E7F0EA',
  wine: '#B84A42',
  wineSoft: '#F6EBEB',
  blue: '#457399',
  gold: '#C48A3A',
  notesBg: '#EDF1EE',
  notesBar: '#3E5C50',
};

const isAndroid =
  Platform.OS === 'android' ||
  (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

// iPhone keeps extra room above the home indicator; Android has no indicator overlapping the bar.
export const tabBarBottomGap = isAndroid ? 8 : Platform.OS === 'web' ? 30 : 24;

export const radius = {
  sm: 10,
  md: 12,
  lg: 16,
};
