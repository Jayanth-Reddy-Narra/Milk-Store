# Brand Guidelines: Reddyagency

## Brand Summary
Reddyagency is a premium business management tool for small milk shop owners. Its look is **dark glass**: frosted, translucent panels floating over a near-black backdrop lit by soft colour glows, with Dairy Yellow reserved for the actions that matter. The goal is a mobile-first, practical and fast experience that feels modern and calm without getting in the way of the work: high contrast, readable at a glance, no decoration that costs clarity or speed.

## Selected Name and Tagline
**Name:** Reddyagency
**Tagline:** Your dairy business, streamlined.

*Other Options:* MilkyWay Tracker, PurePour, DairyDash, WhiteGold Manager
*Other Taglines:* Track every drop, maximize your profit. | The simplest way to run your milk store.

## Color System

### Base
- **Background:** `#0A0A0F` (Night Black, slightly cool)
- **Text Primary:** `#F3F4F6` (Off-White)
- **Text Secondary:** `#9CA3AF` (Muted Gray)
- **Brand Accent:** `#FDE047` (Bright Dairy Yellow, for primary actions, active navigation and key figures only)
- **Text on Accent:** `#121212`
- **Success:** `#22C55E` (Green)
- **Danger/Error:** `#EF4444` (Red)

### Glass
| Token | Value | Use |
|---|---|---|
| Glass surface | `rgba(255,255,255,0.055)` | Cards, sidebar, cart, quick nav |
| Glass surface (strong) | `rgba(24,24,32,0.72)` | Modals, toasts, login card: anything that must stay readable over busy content |
| Glass border | `rgba(255,255,255,0.12)` | 1px edge on every glass surface |
| Glass border (strong) | `rgba(255,255,255,0.18)` | Modals and toasts |
| Top highlight | `inset 0 1px 0 rgba(255,255,255,0.08)` | Light catching the top edge |
| Hover | `rgba(255,255,255,0.08)` | Hovered rows, secondary buttons |
| Divider | `rgba(255,255,255,0.08)` | Table rows, list items inside a panel |
| Input fill | `rgba(0,0,0,0.28)` | Text fields and selects |

### Backdrop glows
Four large, heavily blurred radial gradients behind everything. They give the glass something to refract; keep them faint.
- Dairy Yellow `rgba(253,224,71,0.20)`, top left
- Sky Blue `rgba(56,189,248,0.18)`, bottom right
- Violet `rgba(168,85,247,0.14)`, upper centre
- Green `rgba(34,197,94,0.10)`, bottom left

## Typography
- **Font Family:** System Font Stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif`)
- **Headings:** Bold, clear, tight letter-spacing (Base: 1.5rem to 2rem; 1.25rem page titles on mobile)
- **Key figures** (stat values): Bold, 2rem desktop / 1.5rem mobile, letter-spacing `-0.02em`
- **Body:** Regular weight, high legibility (Base: 1rem)
- **Small/Muted:** (Base: 0.875rem)
- **Line Height:** 1.5 for body, 1.2 for headings.
- **Numbers in tables:** right-aligned with tabular figures (`font-variant-numeric: tabular-nums`).

## Spacing + Layout
- **Base Unit:** 4px
- **Padding/Margin Scale:** `4px (xs)`, `8px (sm)`, `16px (md)`, `24px (lg)`, `32px (xl)`
- **Container Max-Width:** 1200px (Desktop), Full width with a 16px gutter (Mobile)
- **Border Radius:** `10px` inputs, `12px` buttons and nav items, `14px` product tiles, `16px` cards and panels, `20px` modals, fully round for the floating button.
- **Flex/Grid Gaps:** Default `16px`. Cards in a grid rely on the gap alone (no extra bottom margin).

## Components
- **Glass panels** (cards, sidebar, cart, quick nav): Glass surface, 1px glass border, top highlight, soft shadow `0 8px 32px rgba(0,0,0,0.35)`, `backdrop-filter: blur(18px) saturate(140%)`.
- **Stat cards:** Glass panel plus a 1px Dairy Yellow line along the top edge that fades out at both ends.
- **Buttons:**
  - Primary: vertical gradient `#FEEA6B → #FDE047`, black bold text, soft yellow glow `0 4px 16px rgba(253,224,71,0.25)`, inner top highlight. Glow strengthens on hover.
  - Secondary: translucent white `rgba(255,255,255,0.06)`, white text, 1px glass border; `0.12` on hover.
  - Danger: vertical gradient `#F87171 → #EF4444`, white text, soft red glow.
  - Pressed: moves down 1px.
- **Active navigation & tabs:** Dairy Yellow fill, black text, accent glow ring `0 0 0 1px rgba(253,224,71,0.35), 0 6px 20px rgba(253,224,71,0.25)`.
- **Inputs:** Input fill, white text, 1px glass border, 10px radius. Focus: accent border plus a 3px soft accent ring `rgba(253,224,71,0.18)`.
- **Modals:** Strong glass container (blur 24px), 20px radius, deep shadow `0 24px 64px rgba(0,0,0,0.55)`. Overlay `rgba(5,5,10,0.55)` with a light 6px blur so the page behind stays recognisable but quiet.
- **Product tiles (POS):** Translucent `rgba(255,255,255,0.05)` with glass border, **no blur** per tile (many blurred tiles are slow on phones). Hover: brighter fill, yellow-tinted border, lifts 2px.
- **Charts:** Bars fade from Dairy Yellow at the top to `rgba(253,224,71,0.25)` at the base, with 6px rounded top corners. Axis lines use the glass border colour.
- **Toasts:** Strong glass, 16px radius, centred at the bottom.

## Iconography
- Line-style icons.
- Thickness: 2px.
- Use simple, universally understood metaphors (e.g., box for inventory, cart for checkout, chart for reports).
- Keep sizes consistent at `24x24px`.

## Motion
- Fast, subtle, and snappy.
- Transition duration: `150ms` or `200ms`.
- Easing: `ease-in-out` or `cubic-bezier(0.4, 0, 0.2, 1)`.
- Backdrop glows drift very slowly (40s, alternating) so the glass feels alive without drawing attention.
- Modals appear instantly visible and fade in; on close they fade out, then become hidden.
- Examples: Button hover glow changes, tile lift on hover, modal fade-ins.

## Accessibility Checklist
- [x] High contrast ratio (WCAG AA pass for all text). Glass surfaces sit on a near-black backdrop with faint glows, so text keeps its contrast; use the **strong** glass surface wherever text could sit over busy content.
- [x] Visible focus rings for keyboard navigation (`outline: 2px solid var(--brand-accent); outline-offset: 2px;`).
- [x] Semantic HTML elements (nav, main, section, aside, button vs a).
- [x] ARIA labels on icon-only buttons.
- [x] `(prefers-reduced-motion: reduce)`: all transitions and animations off, including the backdrop drift and hover lifts.
- [x] `(prefers-reduced-transparency: reduce)`: glass becomes solid `#18181F` and the backdrop glows are removed.
- [x] Browsers without `backdrop-filter` get near-opaque panels `rgba(24,24,32,0.94)`.
- [x] Closed modals are `inert`, so keyboard and screen-reader users can't reach them.

## CSS Variables Block
```css
:root {
  --bg-primary: #0A0A0F;
  --bg-hover: rgba(255, 255, 255, 0.08);
  --text-primary: #F3F4F6;
  --text-secondary: #9CA3AF;
  --brand-accent: #FDE047;
  --text-accent: #121212;
  --success: #22C55E;
  --danger: #EF4444;
  --border-color: rgba(255, 255, 255, 0.12);

  --glass-bg: rgba(255, 255, 255, 0.055);
  --glass-bg-strong: rgba(24, 24, 32, 0.72);
  --glass-border: rgba(255, 255, 255, 0.12);
  --glass-border-strong: rgba(255, 255, 255, 0.18);
  --glass-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  --glass-shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
  --glass-blur: blur(18px) saturate(140%);
  --input-bg: rgba(0, 0, 0, 0.28);
  --accent-glow: 0 0 0 1px rgba(253, 224, 71, 0.35), 0 6px 20px rgba(253, 224, 71, 0.25);

  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-glass: 16px;
  --spacing-xs: 4px;
  --spacing-sm: 8px;
  --spacing-md: 16px;
  --spacing-lg: 24px;
  --spacing-xl: 32px;
  --transition-fast: 150ms ease-in-out;
}
```

## JSON Token Object
```json
{
  "colors": {
    "background": {
      "primary": "#0A0A0F",
      "hover": "rgba(255,255,255,0.08)"
    },
    "text": {
      "primary": "#F3F4F6",
      "secondary": "#9CA3AF",
      "accent": "#121212"
    },
    "brand": {
      "accent": "#FDE047",
      "success": "#22C55E",
      "danger": "#EF4444"
    },
    "border": "rgba(255,255,255,0.12)",
    "glass": {
      "surface": "rgba(255,255,255,0.055)",
      "surfaceStrong": "rgba(24,24,32,0.72)",
      "border": "rgba(255,255,255,0.12)",
      "borderStrong": "rgba(255,255,255,0.18)",
      "input": "rgba(0,0,0,0.28)",
      "solidFallback": "#18181F"
    },
    "glows": {
      "yellow": "rgba(253,224,71,0.20)",
      "blue": "rgba(56,189,248,0.18)",
      "violet": "rgba(168,85,247,0.14)",
      "green": "rgba(34,197,94,0.10)"
    }
  },
  "effects": {
    "blur": "18px",
    "blurStrong": "24px",
    "shadow": "0 8px 32px rgba(0,0,0,0.35)",
    "shadowModal": "0 24px 64px rgba(0,0,0,0.55)",
    "accentGlow": "0 0 0 1px rgba(253,224,71,0.35), 0 6px 20px rgba(253,224,71,0.25)"
  },
  "radii": {
    "input": "10px",
    "button": "12px",
    "tile": "14px",
    "card": "16px",
    "modal": "20px"
  },
  "spacing": {
    "xs": "4px",
    "sm": "8px",
    "md": "16px",
    "lg": "24px",
    "xl": "32px"
  },
  "motion": {
    "fast": "150ms ease-in-out",
    "backdropDrift": "40s ease-in-out infinite alternate"
  }
}
```
