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
    name: 'Material Clay',
    shortName: 'Clay',
    tagline: 'Soft pillowy clay cards & gentle tactile depth',
    description:
      'Calm, sculptural claymorphic surfaces with soft inner highlights, gentle shadows, and tactile rounded controls.',
    characteristics: ['Soft clay depth', 'Inner specular sheen', 'Calm clarity'],
  },
  {
    id: 'youtube',
    name: 'YouTube Theater',
    shortName: 'Theater',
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
    name: 'MIUIX HyperOS',
    shortName: 'HyperOS',
    tagline: 'Pure black canvas & clean grouped cards',
    description:
      'Understated native HyperOS clarity with pitch-black OLED contrast, clean rounded card groups, and zero visual clutter.',
    characteristics: ['Pure OLED black', 'Grouped cards', 'Clean simplicity'],
  },
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    shortName: 'Glass',
    tagline: 'Crystal frosted capsules & refractive light',
    description:
      'Clean optical frosted panels on a neutral canvas with luminous glass rims that softly refract the playing video.',
    characteristics: ['Clear optical glass', 'Specular rims', 'Dynamic refraction'],
  },
  {
    id: 'classic',
    name: 'Classic Music',
    shortName: 'Classic',
    tagline: 'YouTube Music × Apple Music Now Playing',
    description:
      'Immersive audio-first styling with borderless tonal surfaces, bold typography, and dynamic artwork-tinted atmosphere.',
    characteristics: ['Now Playing wash', 'Tonal surfaces', 'Music-first feel'],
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
