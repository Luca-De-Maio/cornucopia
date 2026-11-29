/** Marca de Cornucopia: cuerno curvo de mimbre con fruta que se derrama. Trazo con el color del texto; la naranja va en cítrico. */
export const CORNUCOPIA_PATHS = {
  horn: [
    "M46 9C30 9 15 19 9.5 35",
    "M46 35C35 36.5 22 39 13.5 41",
    "M9.5 35C7.5 41 10 46.5 14.5 45.5C17.5 44.8 17 41 13.5 41",
    "M35 9.8C31.5 17 31.5 28 35.5 36",
    "M24 13.5C21 20.5 21.5 30.5 25 38.2",
  ],
  mouth: { cx: 46, cy: 22, rx: 5.5, ry: 13 },
};

export default function CornucopiaMark({ size = 58, title }: { size?: number; title?: string }) {
  return (
    <svg
      viewBox="0 0 72 52"
      width={size}
      height={(size * 52) / 72}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className="cornucopia-mark"
    >
      {CORNUCOPIA_PATHS.horn.map((d) => (
        <path key={d} d={d} />
      ))}
      <ellipse {...CORNUCOPIA_PATHS.mouth} />
      {/* uvas que caen */}
      <circle cx="47" cy="42" r="2.6" />
      <circle cx="51.5" cy="44.5" r="2.6" />
      <circle cx="51.5" cy="39.5" r="2.6" />
      {/* naranja */}
      <circle cx="58" cy="31" r="7" fill="#e9fb63" />
      {/* manzana con hoja */}
      <circle cx="56" cy="14" r="6" fill="var(--bg, #f4f2f0)" />
      <path d="M56 8C56 6 57 4.6 58.8 4" />
      <path d="M58.6 6.2C61.5 3.2 65.5 3.4 67 5C64.6 7.6 61.2 7.8 58.6 6.2Z" />
    </svg>
  );
}
