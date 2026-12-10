export type DesignLanguage =
  | 'material'
  | 'youtube'
  | 'nothing'
  | 'miuix'
  | 'liquid-glass'
  | 'classic';

export type ColorMode = 'system' | 'light' | 'dark';
export type ResolvedColorMode = 'light' | 'dark';

export interface AppearancePreferences {
  designLanguage: DesignLanguage;
  colorMode: ColorMode;
  reducedMotion: boolean;
}

export interface DesignLanguageMeta {
  id: DesignLanguage;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  characteristics: string[];
}

export const BRAND_ACCENT_HEX = '#FF0033';

export const DESIGN_LANGUAGES: DesignLanguageMeta[] = [
  {
    id: 'material',
    name: 'Material 3',
    shortName: 'Material',
    tagline: 'Balanced tonal surfaces & expressive shapes',
    description:
      'Default SyncRoom experience built on warm-neutral tonal elevation, rounded controls, and clear typographic hierarchy.',
    characteristics: ['Tonal surfaces', 'Expressive radii', 'Universal clarity'],
  },
  {
    id: 'youtube',
    name: 'YouTube Theater',
    shortName: 'YouTube',
    tagline: 'Media-first layout with crisp framing',
    description:
      'Familiar watch-page structure prioritizing thumbnails, prominent player staging, and compact high-contrast controls.',
    characteristics: ['Theater stage', 'Compact density', 'Media-first tabs'],
  },
  {
    id: 'nothing',
    name: 'Nothing Dots',
    shortName: 'Nothing',
    tagline: 'Monochrome precision & dot-matrix accents',
    description:
      'High-contrast architectural minimalism with technical monospace hierarchy, dotted dividers, and hardware-red highlights.',
    characteristics: ['Monochrome base', 'Dot-matrix motif', 'Technical type'],
  },
  {
    id: 'miuix',
    name: 'MIUIX Hyper',
    shortName: 'MIUIX',
    tagline: 'Layered richness & refined super-ellipses',
    description:
      'Expressive layered cards, soft diffused shadows, bold display typography, and fluid control responsiveness.',
    characteristics: ['Layered depth', 'Generous curves', 'Bold hierarchy'],
  },
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    shortName: 'Glass',
    tagline: 'Frosted translucency & specular depth',
    description:
      'Backdrop-blurred translucent panels with soft rim reflections and curated ambient canvas lighting, tuned for legibility.',
    characteristics: ['Frosted blur', 'Specular edges', 'Floating panels'],
  },
  {
    id: 'classic',
    name: 'Classic',
    shortName: 'Classic',
    tagline: 'Lightweight, conventional & distraction-free',
    description:
      'Zero-blur neutral surfaces, sharp hairline borders, and minimal motion engineered for maximum speed on any device.',
    characteristics: ['Zero blur', 'Crisp borders', 'Ultra-fast'],
  },
];

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  designLanguage: 'material',
  colorMode: 'dark',
  reducedMotion: false,
};

export function isValidDesignLanguage(value: unknown): value is DesignLanguage {
  return (
    value === 'material' ||
    value === 'youtube' ||
    value === 'nothing' ||
    value === 'miuix' ||
    value === 'liquid-glass' ||
    value === 'classic'
  );
}
