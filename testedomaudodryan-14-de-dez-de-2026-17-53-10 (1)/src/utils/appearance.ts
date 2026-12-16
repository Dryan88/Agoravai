import { AppearanceSettings } from '../types';

export interface FontOption {
  value: string;
  label: string;
  category: string;
  previewText: string;
}

export interface FontPairPreset {
  id: string;
  name: string;
  description: string;
  displayFont: string;
  bodyFont: string;
}

export interface AppearanceThemePreset {
  id: string;
  name: string;
  description: string;
  badge: string;
  isDark: boolean;
  recommendedPrimary: string;
  recommendedAccent: string;
  appearance: AppearanceSettings;
}

export const DISPLAY_FONT_OPTIONS: FontOption[] = [
  {
    value: 'Outfit',
    label: 'Outfit',
    category: 'Geométrica Moderna (Padrão)',
    previewText: 'Painel de Comunicação & Aprovação',
  },
  {
    value: 'Bricolage Grotesque',
    label: 'Bricolage Grotesque',
    category: 'Criativa & Expressiva',
    previewText: 'Fluxo Criativo & Entregas Dinâmicas',
  },
  {
    value: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    category: 'Corporativa Contemporânea',
    previewText: 'Central Corporativa de Marketing',
  },
  {
    value: 'Manrope',
    label: 'Manrope',
    category: 'Minimalista & Técnica',
    previewText: 'Gestão de Protocolos & Prazos',
  },
  {
    value: 'Urbanist',
    label: 'Urbanist',
    category: 'Arquitetônica & Elegante',
    previewText: 'Estúdio de Identidade Visual',
  },
  {
    value: 'Barlow Condensed',
    label: 'Barlow Condensed',
    category: 'Editorial & Compacta',
    previewText: 'CAMPANHAS & APROVAÇÃO RÁPIDA',
  },
  {
    value: 'Fraunces',
    label: 'Fraunces',
    category: 'Editorial Serifada',
    previewText: 'Comunicação Institucional',
  },
  {
    value: 'Playfair Display',
    label: 'Playfair Display',
    category: 'Clássica & Sofisticada',
    previewText: 'Direção de Arte & Marca',
  },
];

export const BODY_FONT_OPTIONS: FontOption[] = [
  {
    value: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    category: 'Nítida & Equilibrada (Padrão)',
    previewText: 'Briefing claro e aprovações rápidas para toda a equipe.',
  },
  {
    value: 'DM Sans',
    label: 'DM Sans',
    category: 'Limpa & Objetiva',
    previewText: 'Leitura leve para cartões, filas e formulários.',
  },
  {
    value: 'Manrope',
    label: 'Manrope',
    category: 'Moderna & Precisa',
    previewText: 'Ótima legibilidade em tabelas, protocolos e datas.',
  },
  {
    value: 'Public Sans',
    label: 'Public Sans',
    category: 'Institucional Neutra',
    previewText: 'Clareza máxima para comunicações corporativas.',
  },
  {
    value: 'Lora',
    label: 'Lora',
    category: 'Serifada Amigável',
    previewText: 'Toque editorial refinado para textos e descrições.',
  },
  {
    value: 'Source Serif 4',
    label: 'Source Serif 4',
    category: 'Leitura Editorial',
    previewText: 'Textura clássica com excelente conforto visual.',
  },
];

export const FONT_PAIR_PRESETS: FontPairPreset[] = [
  {
    id: 'modern-corporate',
    name: 'Corporativo Moderno',
    description: 'Limpo, ágil e versátil para uso diário.',
    displayFont: 'Outfit',
    bodyFont: 'Plus Jakarta Sans',
  },
  {
    id: 'creative-studio',
    name: 'Estúdio Criativo',
    description: 'Títulos expressivos com corpo leve.',
    displayFont: 'Bricolage Grotesque',
    bodyFont: 'DM Sans',
  },
  {
    id: 'tech-clean',
    name: 'Geométrico Preciso',
    description: 'Visual técnico, tabular e organizado.',
    displayFont: 'Manrope',
    bodyFont: 'Public Sans',
  },
  {
    id: 'impact-campaign',
    name: 'Campanha & Impacto',
    description: 'Títulos condensados de alto destaque.',
    displayFont: 'Barlow Condensed',
    bodyFont: 'Plus Jakarta Sans',
  },
  {
    id: 'editorial-serif',
    name: 'Editorial Refinado',
    description: 'Personalidade de revista e comunicação premium.',
    displayFont: 'Fraunces',
    bodyFont: 'Source Serif 4',
  },
  {
    id: 'classic-institution',
    name: 'Clássico Institucional',
    description: 'Elegância tradicional com ótima leitura.',
    displayFont: 'Playfair Display',
    bodyFont: 'Lora',
  },
];

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  presetId: 'classic-light',
  appBackgroundColor: '#F4FAF7',
  sidebarBackgroundColor: '#FFFFFF',
  sidebarTextColor: '#0F172A',
  headerBackgroundColor: '#FFFFFF',
  cardBackgroundColor: '#FFFFFF',
  cardBorderColor: '#E2ECE7',
  titleTextColor: '#0F172A',
  bodyTextColor: '#1E293B',
  mutedTextColor: '#64748B',
  displayFont: 'Outfit',
  bodyFont: 'Plus Jakarta Sans',
};

export const APPEARANCE_THEME_PRESETS: AppearanceThemePreset[] = [
  {
    id: 'classic-light',
    name: 'Menta Clara (Padrão)',
    description: 'Superfícies claras e limpas com realce esmeralda.',
    badge: 'Padrão',
    isDark: false,
    recommendedPrimary: '#006B4E',
    recommendedAccent: '#10B981',
    appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
  },
  {
    id: 'menta-corporativa',
    name: 'Menta Corporativa',
    description: 'Fundo esmeralda suave com menu lateral verde profundo.',
    badge: 'Institucional',
    isDark: false,
    recommendedPrimary: '#00995D',
    recommendedAccent: '#F59E0B',
    appearance: {
      presetId: 'menta-corporativa',
      appBackgroundColor: '#ECF4F0',
      sidebarBackgroundColor: '#0B3B2E',
      sidebarTextColor: '#ECFDF5',
      headerBackgroundColor: '#F6FBF8',
      cardBackgroundColor: '#FFFFFF',
      cardBorderColor: '#C8E0D4',
      titleTextColor: '#06281E',
      bodyTextColor: '#1B3B31',
      mutedTextColor: '#4D7165',
      displayFont: 'Plus Jakarta Sans',
      bodyFont: 'Plus Jakarta Sans',
    },
  },
  {
    id: 'areia-editorial',
    name: 'Areia & Terracota',
    description: 'Papel quente e aconchegante com menu espresso.',
    badge: 'Editorial',
    isDark: false,
    recommendedPrimary: '#C2410C',
    recommendedAccent: '#D97706',
    appearance: {
      presetId: 'areia-editorial',
      appBackgroundColor: '#F4EFE7',
      sidebarBackgroundColor: '#29211B',
      sidebarTextColor: '#FAF5EE',
      headerBackgroundColor: '#FAF7F2',
      cardBackgroundColor: '#FFFDF9',
      cardBorderColor: '#E4DACB',
      titleTextColor: '#1F1813',
      bodyTextColor: '#3A2F26',
      mutedTextColor: '#78695B',
      displayFont: 'Fraunces',
      bodyFont: 'DM Sans',
    },
  },
  {
    id: 'indigo-studio',
    name: 'Índigo Estúdio',
    description: 'Tons lavanda discretos com menu lateral profundo.',
    badge: 'Criativo',
    isDark: false,
    recommendedPrimary: '#4F46E5',
    recommendedAccent: '#EC4899',
    appearance: {
      presetId: 'indigo-studio',
      appBackgroundColor: '#EEF1FA',
      sidebarBackgroundColor: '#1E1B4B',
      sidebarTextColor: '#EEF2FF',
      headerBackgroundColor: '#F8F9FE',
      cardBackgroundColor: '#FFFFFF',
      cardBorderColor: '#D5DBF2',
      titleTextColor: '#17153B',
      bodyTextColor: '#2E2A5C',
      mutedTextColor: '#63668E',
      displayFont: 'Bricolage Grotesque',
      bodyFont: 'DM Sans',
    },
  },
  {
    id: 'ardosia-noturna',
    name: 'Ardósia Noturna',
    description: 'Modo escuro elegante em azul-ardósia com leitura confortável.',
    badge: 'Escuro',
    isDark: true,
    recommendedPrimary: '#38BDF8',
    recommendedAccent: '#F59E0B',
    appearance: {
      presetId: 'ardosia-noturna',
      appBackgroundColor: '#0F172A',
      sidebarBackgroundColor: '#090E1A',
      sidebarTextColor: '#F1F5F9',
      headerBackgroundColor: '#131C31',
      cardBackgroundColor: '#1E293B',
      cardBorderColor: '#334155',
      titleTextColor: '#F8FAFC',
      bodyTextColor: '#CBD5E1',
      mutedTextColor: '#94A3B8',
      displayFont: 'Manrope',
      bodyFont: 'Public Sans',
    },
  },
  {
    id: 'floresta-noturna',
    name: 'Floresta Profunda',
    description: 'Dark mode verde-petróleo sofisticado com detalhes menta.',
    badge: 'Escuro',
    isDark: true,
    recommendedPrimary: '#10B981',
    recommendedAccent: '#FBBF24',
    appearance: {
      presetId: 'floresta-noturna',
      appBackgroundColor: '#071813',
      sidebarBackgroundColor: '#04100C',
      sidebarTextColor: '#ECFDF5',
      headerBackgroundColor: '#0A211A',
      cardBackgroundColor: '#0E2921',
      cardBorderColor: '#1E4639',
      titleTextColor: '#F0FDF4',
      bodyTextColor: '#D1FAE5',
      mutedTextColor: '#6EE7B7',
      displayFont: 'Outfit',
      bodyFont: 'Plus Jakarta Sans',
    },
  },
  {
    id: 'grafite-solar',
    name: 'Grafite & Âmbar',
    description: 'Modo escuro neutro em grafite com alto contraste.',
    badge: 'Escuro',
    isDark: true,
    recommendedPrimary: '#EA580C',
    recommendedAccent: '#FACC15',
    appearance: {
      presetId: 'grafite-solar',
      appBackgroundColor: '#18181B',
      sidebarBackgroundColor: '#111114',
      sidebarTextColor: '#FAFAFA',
      headerBackgroundColor: '#202025',
      cardBackgroundColor: '#27272A',
      cardBorderColor: '#3F3F46',
      titleTextColor: '#FAFAFA',
      bodyTextColor: '#E4E4E7',
      mutedTextColor: '#A1A1AA',
      displayFont: 'Urbanist',
      bodyFont: 'DM Sans',
    },
  },
];

const DISPLAY_FONT_SET = new Set(DISPLAY_FONT_OPTIONS.map((f) => f.value));
const BODY_FONT_SET = new Set(BODY_FONT_OPTIONS.map((f) => f.value));

export function isValidHexColorValue(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function normalizeHex(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeAppearance(
  raw: Partial<AppearanceSettings> | undefined | null,
  fallback: AppearanceSettings = DEFAULT_APPEARANCE_SETTINGS
): AppearanceSettings {
  const source = raw && typeof raw === 'object' ? raw : {};
  const presetId =
    typeof source.presetId === 'string' && source.presetId.trim()
      ? source.presetId.trim().slice(0, 64)
      : fallback.presetId;

  const displayFont =
    typeof source.displayFont === 'string' && DISPLAY_FONT_SET.has(source.displayFont.trim())
      ? source.displayFont.trim()
      : fallback.displayFont;

  const bodyFont =
    typeof source.bodyFont === 'string' && BODY_FONT_SET.has(source.bodyFont.trim())
      ? source.bodyFont.trim()
      : fallback.bodyFont;

  return {
    presetId,
    appBackgroundColor: normalizeHex(source.appBackgroundColor, fallback.appBackgroundColor),
    sidebarBackgroundColor: normalizeHex(
      source.sidebarBackgroundColor,
      fallback.sidebarBackgroundColor
    ),
    sidebarTextColor: normalizeHex(source.sidebarTextColor, fallback.sidebarTextColor),
    headerBackgroundColor: normalizeHex(
      source.headerBackgroundColor,
      fallback.headerBackgroundColor
    ),
    cardBackgroundColor: normalizeHex(source.cardBackgroundColor, fallback.cardBackgroundColor),
    cardBorderColor: normalizeHex(source.cardBorderColor, fallback.cardBorderColor),
    titleTextColor: normalizeHex(source.titleTextColor, fallback.titleTextColor),
    bodyTextColor: normalizeHex(source.bodyTextColor, fallback.bodyTextColor),
    mutedTextColor: normalizeHex(source.mutedTextColor, fallback.mutedTextColor),
    displayFont,
    bodyFont,
  };
}

function parseRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#FFFFFF').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function mixHex(hex1: string, hex2: string, weight2: number): string {
  const [r1, g1, b1] = parseRgb(hex1);
  const [r2, g2, b2] = parseRgb(hex2);
  const w = Math.max(0, Math.min(1, weight2));
  const r = Math.round(r1 * (1 - w) + r2 * w);
  const g = Math.round(g1 * (1 - w) + g2 * w);
  const b = Math.round(b1 * (1 - w) + b2 * w);
  return (
    '#' +
    [r, g, b]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isDarkHex(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.35;
}

export function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function applyAppearanceToDocument(
  rawAppearance?: Partial<AppearanceSettings> | null,
  brandPrimaryColor = '#EA1D2C',
  brandAccentColor = '#FFB800'
) {
  if (typeof document === 'undefined') return;
  const app = sanitizeAppearance(rawAppearance, DEFAULT_APPEARANCE_SETTINGS);
  const root = document.documentElement;
  const cardIsDark = isDarkHex(app.cardBackgroundColor);
  const sidebarIsDark = isDarkHex(app.sidebarBackgroundColor);

  const surfaceSubtle = cardIsDark
    ? mixHex(app.cardBackgroundColor, '#FFFFFF', 0.07)
    : mixHex(app.cardBackgroundColor, '#0F172A', 0.04);
  const surfaceHover = cardIsDark
    ? mixHex(app.cardBackgroundColor, '#FFFFFF', 0.12)
    : mixHex(app.cardBackgroundColor, '#0F172A', 0.07);
  const inputBg = cardIsDark
    ? mixHex(app.cardBackgroundColor, '#000000', 0.22)
    : app.cardBackgroundColor;

  const sidebarMuted = mixHex(app.sidebarTextColor, app.sidebarBackgroundColor, 0.38);
  const sidebarHover = sidebarIsDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.055)';
  const sidebarBorder = sidebarIsDark
    ? mixHex(app.sidebarBackgroundColor, '#FFFFFF', 0.14)
    : app.cardBorderColor;

  root.style.setProperty('--app-bg', app.appBackgroundColor);
  root.style.setProperty('--sidebar-bg', app.sidebarBackgroundColor);
  root.style.setProperty('--sidebar-text', app.sidebarTextColor);
  root.style.setProperty('--sidebar-muted', sidebarMuted);
  root.style.setProperty('--sidebar-hover', sidebarHover);
  root.style.setProperty('--sidebar-border', sidebarBorder);
  root.style.setProperty('--header-bg', hexToRgba(app.headerBackgroundColor, 0.94));
  root.style.setProperty('--header-bg-solid', app.headerBackgroundColor);
  root.style.setProperty('--card-bg', app.cardBackgroundColor);
  root.style.setProperty('--card-border', app.cardBorderColor);
  root.style.setProperty('--surface-subtle', surfaceSubtle);
  root.style.setProperty('--surface-hover', surfaceHover);
  root.style.setProperty('--input-bg', inputBg);
  root.style.setProperty('--title-color', app.titleTextColor);
  root.style.setProperty('--body-color', app.bodyTextColor);
  root.style.setProperty('--muted-color', app.mutedTextColor);
  root.style.setProperty('--brand-primary', normalizeHex(brandPrimaryColor, '#EA1D2C'));
  root.style.setProperty('--brand-accent', normalizeHex(brandAccentColor, '#FFB800'));
  root.style.setProperty(
    '--font-display',
    `'${app.displayFont}', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif`
  );
  root.style.setProperty(
    '--font-sans',
    `'${app.bodyFont}', -apple-system, BlinkMacSystemFont, sans-serif`
  );
  root.dataset.themeMode = cardIsDark ? 'dark' : 'light';
}
