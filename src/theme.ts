import { Platform } from 'react-native';

// 페일 슬레이트(시안 02) — 순백 카드(#FFFFFF) + 쿨그레이 1px 테두리(#E4E8EB), 연한 슬레이트 배경(#F5F6F7), 그림자 없음.
// 달력 점 구분: 휴강(wine #B84A42) · 빈시간(gold #C48A3A) · 보강(moss #4E8262) · 레슨(pine #4A6274).
export const colors = {
  bg: '#F5F6F7',
  paper: '#FFFFFF',
  ink: '#26313A',
  muted: '#7A8792',
  line: '#E4E8EB',
  cardLine: '#E4E8EB',
  rule: '#D8DDE2',
  onAccent: '#FFFFFF',
  pine: '#4A6274',
  pineSoft: '#EEF1F3',
  clay: '#8F6A52',
  claySoft: '#F3EEEA',
  moss: '#4E8262',
  mossSoft: '#EAF2ED',
  wine: '#B84A42',
  wineSoft: '#F7ECEB',
  blue: '#4A6274',
  gold: '#C48A3A',
  notesBg: '#F1F3F5',
  notesBar: '#4A6274',
};

const isAndroid =
  Platform.OS === 'android' ||
  (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

// iPhone keeps extra room above the home indicator; Android has no indicator overlapping the bar.
export const tabBarBottomGap = isAndroid ? 8 : Platform.OS === 'web' ? 30 : 24;

export const radius = {
  sm: 10,
  md: 12,
  lg: 12,
};
