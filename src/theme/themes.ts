// Theme tokens. Theme choice is independent of anything about the user.
export interface ThemeTokens {
  'bg-desktop': string;
  'bg-desktop-2': string; // second wallpaper colour (gradient/plaid)
  surface: string;
  'surface-raised': string;
  'surface-sunken': string;
  primary: string; // decorative accent
  'primary-strong': string; // button fill; must reach 4.5:1 with on-primary
  'on-primary': string;
  secondary: string;
  accent: string;
  chrome: string;
  text: string;
  'text-muted': string;
  'border-light': string;
  'border-dark': string;
  'titlebar-from': string;
  'titlebar-to': string;
  'on-titlebar': string;
  focus: string;
  success: string;
  warning: string;
  danger: string;
}

export interface Theme {
  id: string;
  name: string;
  blurb: string;
  tokens: ThemeTokens;
  /** Minimal themes switch off glossy gradients, wallpaper pattern & stickers. */
  minimal?: boolean;
  dark?: boolean;
}

export const THEMES: Theme[] = [
  {
    id: 'bubblegum',
    name: 'Bubblegum Desktop',
    blurb: 'Glossy pink, lavender & aqua',
    tokens: {
      'bg-desktop': '#F7C7E5',
      'bg-desktop-2': '#EFB3DA',
      surface: '#FFEAF6',
      'surface-raised': '#FFF6FC',
      'surface-sunken': '#F9DDEE',
      primary: '#E84A9B',
      'primary-strong': '#A92770',
      'on-primary': '#FFFFFF',
      secondary: '#BFA5F2',
      accent: '#8FE7E2',
      chrome: '#E8E8F1',
      text: '#321B31',
      'text-muted': '#6A5269',
      'border-light': '#FFFFFF',
      'border-dark': '#A94C8A',
      'titlebar-from': '#C2307F',
      'titlebar-to': '#7E4BC4',
      'on-titlebar': '#FFFFFF',
      focus: '#3A2BD1',
      success: '#2E7D57',
      warning: '#8A5700',
      danger: '#B32642',
    },
  },
  {
    id: 'silver',
    name: 'Silver Cyber',
    blurb: 'Chrome, charcoal & icy blue',
    tokens: {
      'bg-desktop': '#B9C3CF',
      'bg-desktop-2': '#A6B2C0',
      surface: '#E9EDF2',
      'surface-raised': '#F7F9FB',
      'surface-sunken': '#DCE2E9',
      primary: '#5AA9E6',
      'primary-strong': '#1F4E79',
      'on-primary': '#FFFFFF',
      secondary: '#9FB4C7',
      accent: '#B8F1FF',
      chrome: '#D9DEE5',
      text: '#1B232C',
      'text-muted': '#4C5866',
      'border-light': '#FFFFFF',
      'border-dark': '#6B7787',
      'titlebar-from': '#2C3E55',
      'titlebar-to': '#4F6E8F',
      'on-titlebar': '#FFFFFF',
      focus: '#D1006F',
      success: '#2B7A4B',
      warning: '#875300',
      danger: '#B02A37',
    },
  },
  {
    id: 'lavender',
    name: 'Lavender Dream',
    blurb: 'Lilac, white & soft purple',
    tokens: {
      'bg-desktop': '#D9CCF5',
      'bg-desktop-2': '#CBB9F0',
      surface: '#F3EEFF',
      'surface-raised': '#FBF9FF',
      'surface-sunken': '#E7DEFB',
      primary: '#9D7BE0',
      'primary-strong': '#5B3A9E',
      'on-primary': '#FFFFFF',
      secondary: '#F2B8E0',
      accent: '#B5EAD7',
      chrome: '#ECE9F4',
      text: '#2A1F3D',
      'text-muted': '#5E5275',
      'border-light': '#FFFFFF',
      'border-dark': '#8770B8',
      'titlebar-from': '#6A47B8',
      'titlebar-to': '#A0569E',
      'on-titlebar': '#FFFFFF',
      focus: '#B3005F',
      success: '#2E7D57',
      warning: '#875300',
      danger: '#B32642',
    },
  },
  {
    id: 'cherry',
    name: 'Cherry Pop',
    blurb: 'Cherry red, cream & black',
    tokens: {
      'bg-desktop': '#F4D9CF',
      'bg-desktop-2': '#EEC6B8',
      surface: '#FFF6EC',
      'surface-raised': '#FFFCF7',
      'surface-sunken': '#F7E6D8',
      primary: '#E0314B',
      'primary-strong': '#A11A2F',
      'on-primary': '#FFFFFF',
      secondary: '#F7A1B5',
      accent: '#1E1B1E',
      chrome: '#EDE7E2',
      text: '#24151A',
      'text-muted': '#644B50',
      'border-light': '#FFFFFF',
      'border-dark': '#9C4050',
      'titlebar-from': '#1E1B1E',
      'titlebar-to': '#A11A2F',
      'on-titlebar': '#FFFFFF',
      focus: '#1D4ED8',
      success: '#2E7D57',
      warning: '#875300',
      danger: '#A11A2F',
    },
  },
  {
    id: 'aqua',
    name: 'Aqua Web',
    blurb: 'Aqua, blue, silver & white',
    tokens: {
      'bg-desktop': '#BDEBEF',
      'bg-desktop-2': '#A6E0E8',
      surface: '#ECFAFB',
      'surface-raised': '#F8FEFF',
      'surface-sunken': '#D9F2F5',
      primary: '#24B3C7',
      'primary-strong': '#0B5F8A',
      'on-primary': '#FFFFFF',
      secondary: '#9CC8F2',
      accent: '#E3E8F0',
      chrome: '#E1E8EE',
      text: '#0F2733',
      'text-muted': '#3F5C6A',
      'border-light': '#FFFFFF',
      'border-dark': '#4A8FA6',
      'titlebar-from': '#0B5F8A',
      'titlebar-to': '#127A8F',
      'on-titlebar': '#FFFFFF',
      focus: '#C2006B',
      success: '#2B7A4B',
      warning: '#875300',
      danger: '#B02A37',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight Desktop',
    blurb: 'Navy, plum, silver & neon',
    dark: true,
    tokens: {
      'bg-desktop': '#141A33',
      'bg-desktop-2': '#1C2346',
      surface: '#222A4D',
      'surface-raised': '#2B3460',
      'surface-sunken': '#1A2142',
      primary: '#FF5FC8',
      'primary-strong': '#FF8AD8',
      'on-primary': '#22102A',
      secondary: '#8C7BFF',
      accent: '#5CF2E3',
      chrome: '#3A4470',
      text: '#F2F0FA',
      'text-muted': '#BDB8D6',
      'border-light': '#46508A',
      'border-dark': '#0C1024',
      'titlebar-from': '#4B2A7A',
      'titlebar-to': '#1F3B78',
      'on-titlebar': '#FFFFFF',
      focus: '#5CF2E3',
      success: '#6BDDA0',
      warning: '#FFC861',
      danger: '#FF8A9C',
    },
  },
  {
    id: 'minimal',
    name: 'Minimal Mode',
    blurb: 'Calm, high contrast, no decoration',
    minimal: true,
    tokens: {
      'bg-desktop': '#F2F2F2',
      'bg-desktop-2': '#F2F2F2',
      surface: '#FFFFFF',
      'surface-raised': '#FFFFFF',
      'surface-sunken': '#F4F4F5',
      primary: '#111111',
      'primary-strong': '#111111',
      'on-primary': '#FFFFFF',
      secondary: '#D4D4D8',
      accent: '#E4E4E7',
      chrome: '#E4E4E7',
      text: '#111111',
      'text-muted': '#52525B',
      'border-light': '#D4D4D8',
      'border-dark': '#71717A',
      'titlebar-from': '#FFFFFF',
      'titlebar-to': '#FFFFFF',
      'on-titlebar': '#111111',
      focus: '#1D4ED8',
      success: '#166534',
      warning: '#854D0E',
      danger: '#B91C1C',
    },
  },
];

export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.tokens)) root.style.setProperty(`--${k}`, v);
  root.dataset.theme = theme.id;
  root.dataset.minimal = theme.minimal ? 'true' : 'false';
  root.style.colorScheme = theme.dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.tokens['bg-desktop']);
}

// ---- WCAG contrast helpers (used by tests, and available for a future custom-theme editor) ----
function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
export function luminance(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
