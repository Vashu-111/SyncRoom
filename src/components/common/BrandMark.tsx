import { useTheme } from '../../theme/ThemeProvider.tsx';

export function BrandMark({ size = 24 }: { size?: number }) {
  const { designLanguage } = useTheme();
  const radius =
    designLanguage === 'classic'
      ? 5
      : designLanguage === 'nothing'
        ? 4
        : designLanguage === 'youtube'
          ? 6
          : 7;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="28" height="28" rx={radius} fill="var(--brand-accent)" />
      {designLanguage === 'nothing' ? (
        /* Crisp dot-matrix play glyph for Nothing Dots personality */
        <>
          <circle cx="9.5" cy="9.5" r="1.5" fill="#FFFFFF" />
          <circle cx="9.5" cy="14" r="1.5" fill="#FFFFFF" />
          <circle cx="9.5" cy="18.5" r="1.5" fill="#FFFFFF" />
          <circle cx="13.5" cy="11.75" r="1.5" fill="#FFFFFF" />
          <circle cx="13.5" cy="16.25" r="1.5" fill="#FFFFFF" />
          <circle cx="17.5" cy="14" r="1.5" fill="#FFFFFF" />
          <circle cx="21" cy="10.5" r="1.15" fill="#FFFFFF" fillOpacity="0.65" />
          <circle cx="21" cy="14" r="1.15" fill="#FFFFFF" fillOpacity="0.65" />
          <circle cx="21" cy="17.5" r="1.15" fill="#FFFFFF" fillOpacity="0.65" />
        </>
      ) : (
        /* Iconic SyncRoom play + broadcast sync arcs */
        <>
          <path d="M8.5 9.8L14.5 14L8.5 18.2V9.8Z" fill="#FFFFFF" />
          <path
            d="M16.8 10.2C18.4 11.4 19.3 12.6 19.3 14C19.3 15.4 18.4 16.6 16.8 17.8"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M19.8 7.8C22 9.5 23.1 11.6 23.1 14C23.1 16.4 22 18.5 19.8 20.2"
            stroke="#FFFFFF"
            strokeOpacity="0.62"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}
