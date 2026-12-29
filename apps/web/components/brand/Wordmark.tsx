/**
 * UNDERCUT wordmark: wide, slanted heavy capitals with one diagonal cut through the U,
 * the "undercut" slice. Rendered as SVG text so it scales crisply at any size.
 */
export function Wordmark({ className = '', title = 'UNDERCUT' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 620 110" className={className} role="img" aria-label={title}>
      <defs>
        <mask id="undercut-slice">
          <rect width="620" height="110" fill="white" />
          {/* The cut: a 12° slice through the first letter. */}
          <polygon points="44,118 58,118 86,-8 72,-8" fill="black" />
        </mask>
      </defs>
      <text
        x="6"
        y="92"
        mask="url(#undercut-slice)"
        fill="currentColor"
        style={{
          fontFamily: 'var(--font-titillium)',
          fontWeight: 900,
          fontStyle: 'italic',
          fontSize: 112,
          letterSpacing: '-2px',
        }}
        textLength="606"
        lengthAdjust="spacingAndGlyphs"
      >
        UNDERCUT
      </text>
      <polygon points="58,118 63,118 91,-8 86,-8" fill="var(--color-red)" />
    </svg>
  );
}
