/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Refined cool-neutral dark palette.
        // FREEZE RULE (research/01-design-spec.md §1, plan 04 DEC-token-freeze):
        // these `ink` hexes, `line`, and `accent.DEFAULT`/`accent.soft` MUST NOT
        // change value or shape — `border-line`/`bg-accent`/`text-accent` are used
        // app-wide. New tokens only ADD keys/namespaces below; never fold `line`
        // or `accent` into a bare scale (that drops their unprefixed utilities).
        ink: {
          950: '#0a0b0e',
          900: '#101218',
          850: '#14161d',
          800: '#191c24',
          700: '#272b36',
          600: '#3b4150',
        },
        line: '#262a35',
        code: '#0c0e13',
        accent: {
          DEFAULT: '#7c8cff',
          soft: '#5566d6',
        },
        // Additive — surfaces from research/01 §1 not already covered by `ink`/`code`.
        // (Accent hues — indigo/purple/cyan/green/amber/rose/gray — already resolve to
        // Tailwind's default violet/cyan/emerald/amber/rose/zinc palettes, already in
        // use throughout the app; no new hue scale needed.)
        surface: {
          toolchip: '#0e1016', // tool-call chip
          bubble: '#12121c', // message bubble / card
          divider: '#1c2029', // pane-header / stat-cell inner divider
          rowtop: '#16191f', // table row top border (barely-there)
        },
        // Additive — text-ramp shades not already covered by Tailwind's default zinc scale.
        fg: {
          output: '#c8ccd4', // agent/output text
          tertiary: '#8b8f99', // dirs, tertiary labels
          linenum: '#3f4350', // line numbers, "· N chars"
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      // Additive — the numeric radius steps from research/01 §1 not already
      // covered by Tailwind's named scale (sm=2 DEFAULT=4 md=6 lg=8 xl=12 2xl=16
      // 3xl=24 full=9999, all left untouched).
      borderRadius: {
        3: '3px', // status-square
        5: '5px', // span-glyph / badges
        7: '7px', // stat-chips / logo / stage-tabs / sync-btn / graph-nodes
        9: '9px', // feedback-buttons / textarea / banner
        10: '10px', // tool-chip / output-box / selection-bar
        14: '14px', // modal
      },
    },
  },
  plugins: [],
}
