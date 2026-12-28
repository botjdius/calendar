import { Platform } from 'react-native';

export const colors = {
  bg: '#F2F2F7',
  paper: '#FFFFFF',
  ink: '#000000',
  muted: '#8E8E93',
  line: '#E5E5EA',
  pine: '#007AFF',
  pineSoft: '#E5F1FF',
  clay: '#FF3B30',
  claySoft: '#FFEBE9',
  moss: '#248A3D',
  mossSoft: '#E4F7E8',
  wine: '#D70015',
  wineSoft: '#FFE5E7',
  blue: '#007AFF',
  gold: '#FFCC00',
  notesBg: '#FFFBEB',
  notesBar: '#FFCC00',
};

const isAndroid =
  Platform.OS === 'android' ||
  (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

// iPhone keeps extra room above the home indicator; Android has no indicator overlapping the bar.
export const tabBarBottomGap = isAndroid ? 8 : Platform.OS === 'web' ? 30 : 24;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
};
