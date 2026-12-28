<div align="center">

# SUGR® — Streetwear E-Commerce Landing

### *Brutalist Design meets High-Conversion UX.*

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![Vercel](https://img.shields.io/badge/Deployed_on_Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://vercel.com)

### [🔗 Live Demo → sugar-landing.vercel.app](https://sugar-landing.vercel.app)

*A one-page, zero-dependency storefront built to sell a drop — and to prove that premium design and raw performance are not a trade-off.*

</div>

---

## 📑 Table of Contents

- [🎯 About the Project](#-about-the-project)
- [✨ Key Features](#-key-features)
- [🔒 047 Collection (Friends & Family)](#-047-collection-friends--family)
- [🛠️ Tech Stack](#-tech-stack)
- [📂 Project Structure](#-project-structure)
- [⚡ Performance & Accessibility](#-performance--accessibility)
- [🧩 Design System](#-design-system)
- [🚀 Getting Started](#-getting-started)
- [☁️ Deployment](#-deployment)
- [📈 Why It Converts](#-why-it-converts)
- [🗺️ Roadmap](#-roadmap)
- [📄 License & Credits](#-license--credits)

---

## 🎯 About the Project

**SUGR®** is a premium streetwear label built on authenticity: *"Born in the block."* This landing page is not a generic template with a logo dropped on top — it is a brand artefact designed to make the visitor **feel the street before they see the price**.

The visual language is **Neo-Brutalism**: raw 1px borders, oversized **Unbounded** typography, outlined headline text, full-bleed monochrome photography and a single neon-pink accent (`#FF0099`) used with surgical restraint. Nothing is soft, nothing is rounded, nothing is decorative for the sake of it.

Underneath that aggressive surface lives a **conversion-first e-commerce UX**: thumb-reachable navigation, preselected sizes, a single-tap *RESERVE* flow and instant feedback on every action. The result is a storefront that reads like an editorial, behaves like a native app, and loads like a static page.

> **The challenge:** deliver a drop-ready storefront for a fashion brand with zero backend, zero build pipeline and zero framework overhead — without sacrificing the product interactions modern shoppers expect.
>
> **The approach:** semantic HTML as the foundation, utility-first CSS for speed of iteration, hand-written CSS for motion and layout, and a small vanilla JS layer for the commerce logic.

---

## ✨ Key Features

- ✅ **047 Catalogue Grid (3 + 2)** — A 12-column layout (`grid-template-columns: repeat(12, 1fr)`) for the five 047 models: three cards on the first row and two centred on the second (cards 4 and 5 start at columns 3 and 7, so every card is 4 columns wide and the second row leaves no hole on the right). On tablet (`≤ 1024px`) it becomes 2 + 2 + 1 with the fifth card centred (column 4) and on mobile (`≤ 768px`) every card spans 12. All of it is scoped to `.grid-section` so the Next Drop grid keeps its own four-up layout.
- ✅ **047 Friends & Family Gate** — The Drop 01 section is private by default: a lock panel replaces the grid until the visitor enters `SUGR047`. The unlock persists in `sessionStorage` and can be shared with `?code=SUGR047`; the rest of the storefront stays public.
- ✅ **E-Commerce UX** — Interactive size selector (`aria-pressed` state synced with the active class) and a *RESERVE* link that carries the exact model **and** active size to the Tally form (`?model=…&size=…`). If `TALLY_FORM_URL` is ever left on the `CAMBIAR_ESTO` placeholder, the existing Toast explains that reservations are not configured yet.
- ✅ **Next Drop / Waitlist Section** — A second, uniform 4-up grid (`.next-drop-grid`) for the upcoming collection, with neon `COMING SOON` badges and non-destructive *Notify Me* buttons that confirm with a 2-second `REGISTERED ✓` state. Collapses to 2 columns on tablet and 1 column on mobile.
- ✅ **Scroll-Snap Lookbook** — Full-bleed horizontal gallery using `scroll-snap-type: x mandatory` + `scroll-snap-align: center`, with a hidden scrollbar for a native-app feel on touch devices.
- ✅ **Mobile-First Navigation** — Fixed bottom navigation bar on mobile (`≤ 768px`), engineered around the thumb-zone and padded with `env(safe-area-inset-bottom)` so it never collides with iOS gesture bars.
- ✅ **Performance Optimized** — Compressed WebP assets (every 047 product shot is between 20 KB and 53 KB), `fetchpriority="high"` + `loading="eager"` on the LCP hero image, and `loading="lazy"` + `decoding="async"` on everything below the fold. The two 047 hover loops (`flamenco-loop.mp4`, `carpas-loop.mp4`) are `preload="none"`, so neither `.mp4` is requested until the visitor actually hovers that card.
- ✅ **Zero Bloat** — 100% Vanilla JS (no jQuery, no React) and Tailwind CSS via CDN. No `npm install`, no bundler, no hydration cost.
- ✅ **Progressive Enhancement** — A `<noscript>` fallback reveals every `.fade-in` element, and the rest of the storefront stays readable without JavaScript. The private 047 grid is the deliberate exception: it needs JS to unlock.
- ✅ **Motion That Respects Users** — Scroll reveals use `IntersectionObserver`, and the entire motion layer is disabled under `prefers-reduced-motion: reduce`, both in CSS and in JS.
- ✅ **Brutalist Micro-Details** — Infinite CSS-only marquees (top ticker + oversized bottom marquee), grayscale-to-color image hover, outlined display type via `-webkit-text-stroke`, and custom inline SVG logotype.

---

## 🔒 047 Collection (Friends & Family)

The main product section (`#drops`) is a private drop, not a public catalogue. The section header, lock panel and product grid live together, but the grid starts with `is-locked` and is hidden until the correct code is entered. The hero, origins, Next Drop, manifesto, lookbook and craft teaser remain public.

| Piece | Implementation |
| :--- | :--- |
| **Access code** | `SUGR047` (trimmed and uppercased on submit). |
| **Persistence** | `sessionStorage` key `sugr_047_unlocked`; reloads in the same tab stay unlocked. |
| **Share link** | `?code=SUGR047` unlocks on load, then `history.replaceState` removes the `code` parameter so the URL ends clean. |
| **Locked state** | `.lock-panel` visible, `.grid-wrapper.is-locked` hidden. |
| **Unlocked state** | `.lock-panel.is-unlocked` hidden, grid visible. |
| **Products** | Five cards at `€30.00`, each with a `.product-colorway` line (Space Mono 10px, `#888`, `letter-spacing: .1em`, uppercase) between the name and the size selector, and `<a class="reserve-btn" data-model="...">RESERVE →</a>`. |
| **Counter** | `.grid-counter` under the section subtitle reads `05 ITEMS`. |
| **Badges** | None: the 047 cards carry no `.product-badge` (the Next Drop cards keep their neon `COMING SOON` badges). |
| **Layout** | 3 + 2 on desktop (row 1 = cards 1-3 at `span 4`; card 4 at `grid-column: 3 / span 4`; card 5 at `grid-column: 7 / span 4`, so the 2-card row is centred), 2 + 2 + 1 on tablet (`≤ 1024px`, card 5 at `grid-column: 4 / span 6`) and 1 per row on mobile (`≤ 768px`). |
| **Models sent to Tally** | `BALDOSINES`, `FLAMENCO`, `POKER`, `CARPAS`, `VERMUT`. |
| **Tally form** | `TALLY_FORM_URL` in `js/script.js` is `https://tally.so/r/WJz19Q` (the `TODO` marks the line, so it is trivial to swap if the form changes). |
| **Reservation URL** | `${TALLY_FORM_URL}?model=${encodeURIComponent(model)}&size=${encodeURIComponent(size)}`, opened in a new tab. `size` comes from the active `.size-btn` inside the same card. |
| **Placeholder behaviour** | If `TALLY_FORM_URL` ever contains `CAMBIAR_ESTO`, RESERVE does not navigate; it shows the existing toast: *Formulario de reserva sin configurar todavía*. |

To test the locked state again after unlocking, clear `sessionStorage` for the site (or use a private window) and reload without `?code=`.

### 🧾 047 catalogue (definitive)

Five models, named after the block. Every card is `€30.00`, has no badge, carries `data-product` + `data-model` on the `.product-item` wrapper and `data-model` on its RESERVE link. Three cards hover-swap to a back shot; FLAMENCO and CARPAS play a muted 4 s loop instead.

| # | Model (`data-model`) | Colorway | Front image | Back image | Hover | Tally `model` |
| :-- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **BALDOSINES** | `OFF-WHITE · GOLD LOGO` | `assets/images/baldosines-front.webp` | `assets/images/baldosines-back.webp` | swap | `BALDOSINES` |
| 2 | **FLAMENCO** | `BEIGE · FLAMENCO PRINT` | `assets/images/flamenco-front.webp` | — (video loop) | loop | `FLAMENCO` |
| 3 | **POKER** | `BLACK · POKER PRINT` | `assets/images/poker-front.webp` | `assets/images/poker-back.webp` | swap | `POKER` |
| 4 | **CARPAS** | `BLACK · CARPAS PRINT` | `assets/images/carpas-front.webp` | — (video loop) | loop | `CARPAS` |
| 5 | **VERMUT** | `NAVY · ORANGE LOGO` | `assets/images/vermut-front.webp` | `assets/images/vermut-back.webp` | swap | `VERMUT` |

- **Layout** — desktop 3 + 2 (row of three, then a centred row of two), tablet 2 + 2 + 1 with the last card centred, mobile stacked.
- **Swap (BALDOSINES, POKER, VERMUT)** — `.img-front` + `.img-back` inside `.product-img-wrap`: the back shot fades in over the front on hover (no fade-out of the front, so the plate never shows through).
- **Hover loop (FLAMENCO, CARPAS)** — no `.img-back`: `<video class="product-loop" muted loop playsinline preload="none">` sits on top of the front shot (`position: absolute; inset: 0; object-fit: cover; opacity: 0 → 1`, same 0.6 s fade), so the anti-gap rule still holds. `js/script.js` calls `play()` on the card's `mouseenter` and `pause()` + `currentTime = 0` on `mouseleave`; with `preload="none"` the `.mp4` is only fetched on the first hover (no IntersectionObserver, no autoplay). The two small source photos get `transform: scale(1.06)` at rest so their framing matches the other three plates.
- **No badges** — the old `320 GSM` / `GARMENT DYED` / `EDITION 100` / `NEW DROP` / `LIMITED` / `BEST SELLER` badges and the six `tee-*` product shots were retired from the grid. The `tee-*` files are still in `assets/images/` (nothing deleted) in case the previous drop is restored.

---

## 🛠️ Tech Stack

| Technology | Role in this project |
| :--- | :--- |
| **HTML5** | Semantic structure and accessibility: `<nav>`, `<main>`, `<section>`, `<footer>`, plus ARIA labels, `aria-live` and `aria-pressed` states. |
| **Tailwind CSS** | Utility-first styling (CDN build) for rapid iteration on spacing, responsive utilities and small state styles. |
| **Custom CSS** | The design layer: brutalist borders, marquees, image filters, `clamp()` fluid type, scroll-snap and all motion. |
| **Vanilla JS** | Intersection Observer reveals, size selector state, 047 unlock/sessionStorage logic, hover loops for the FLAMENCO / CARPAS cards, RESERVE + Toast and mobile nav state — no dependencies. |
| **Vercel** | Deploy, CI/CD on every push to `main`, and global edge hosting. |
| **Unbounded** | Display typeface (Google Fonts, weights 300/500/700/900) that carries the entire brand voice. |

**Deliberately absent:** React, Vue, GSAP, jQuery, CSS-in-JS, a bundler and a `node_modules` folder. Every kilobyte in this repo earns its place.

---

## 📂 Project Structure

```text
sugar-landing/
├── index.html          # Estructura semántica principal
├── css/
│   └── styles.css      # Estilos personalizados y animaciones
├── js/
│   └── script.js       # Lógica de UI, Observer y E-commerce
├── assets/
│   ├── images/         # Assets optimizados (WebP/JPG/PNG)
│   │   ├── hero-overlay.webp    # LCP image (fetchpriority="high")
│   │   ├── bleed-block.webp    # "Born in the block" full-bleed overlay
│   │   ├── lookbook-01.webp    # Lookbook slide 01
│   │   ├── lookbook-02.jpg     # Lookbook slide 02
│   │   ├── lookbook-03.webp    # Lookbook slide 03
│   │   ├── baldosines-front.webp / baldosines-back.webp   # 047: BALDOSINES
│   │   ├── flamenco-front.webp   / flamenco-back.webp     # 047: FLAMENCO
│   │   ├── poker-front.webp      / poker-back.webp        # 047: POKER
│   │   ├── carpas-front.webp     / carpas-back.webp       # 047: CARPAS
│   │   ├── vermut-front.webp     / vermut-back.webp       # 047: VERMUT
│   │   └── tee-black.png … tee-06.jpeg    # Legacy drop shots (unused, kept on disk)
│   └── video/
│       ├── sugr-culture.mp4    # SUGR CULTURE loop (preload="metadata")
│       ├── flamenco-loop.mp4   # 047: hover loop de FLAMENCO (~4 s, 1920×1080)
│       └── carpas-loop.mp4     # 047: hover loop de CARPAS (~4 s, 1920×1080)
└── README.md           # You are here
```

No transpilation, no minification step, no config archaeology: what you clone is what ships.

> ⚠️ **Next Drop assets:** the four products in `#next-drop` currently point to temporary Unsplash URLs. Replace them with `assets/images/next-01.webp` … `next-04.webp` before the final deploy (the `TODO` comment in `index.html` marks the exact spot).

---

## ⚡ Performance & Accessibility

Performance and accessibility were treated as **design constraints**, not as a post-launch audit.

### ⚡ Performance decisions

- WebP for photographic assets (`hero-overlay`, `bleed-block`, lookbook slides), with transparent PNGs kept only where the product cut-out requires an alpha channel.
- The hero image — the LCP element — is the only image loaded eagerly, and it carries `fetchpriority="high"`.
- Everything below the fold uses `loading="lazy"` + `decoding="async"` so the first paint is never blocked.
- All animations are CSS-only (`transform`/`opacity`) with `will-change` hints on the marquees.
- No JS framework, no hydration, no blocking bundle: the entire interaction layer stays under 200 lines.
- Fluid typography via `clamp()` removes the need for dozens of media-query font overrides.

### ♿ Accessibility decisions

- Semantic landmarks (`<nav>`, `<main>`, `<section>`, `<footer>`) and descriptive `alt` text on every image.
- `role="status"` + `aria-live="polite"` on the cart Toast, so screen readers announce additions.
- `aria-pressed` kept in sync with the active size button.
- `aria-current` set on the active mobile nav item.
- Decorative marquees hidden from assistive tech (`aria-hidden="true"`).
- `prefers-reduced-motion` honoured in CSS **and** JS (reveals show instantly).
- `<noscript>` fallback guarantees content is visible without JavaScript.
- `env(safe-area-inset-bottom)` keeps the bottom nav clear of device gesture areas.

> 💡 Run `Lighthouse` against the live demo to verify the current scores — this project intentionally avoids third-party scripts, so the budget stays predictable.

---

## 🧩 Design System

Every visual decision is driven by a small, documented set of tokens in `css/styles.css`:

| Token | Value | Applied to |
| :--- | :--- | :--- |
| `--bg` | `#0A0A0A` | Page canvas — near-black, never pure `#000` for body copy comfort |
| `--text` | `#F4F4F5` | Primary type, 1px borders, SVG logotype |
| `--accent` | `#FF0099` | Neon pink: active states, CTAs, ticker, scarcity and waitlist signals |
| `--muted` | `#666666` | Secondary metadata, inactive nav items |
| `--line` | `rgba(255,255,255,0.1)` | The brutalist hairline grid that holds the layout together |
| Display font | `Unbounded` 300–900 | Headlines, prices, buttons, labels |
| Type scale | `clamp(2rem, 13vw, 16rem)` | Hero headline that scales without breakpoints |

---

## 🚀 Getting Started

No installation. No build. No package manager.

```bash
# 1. Clone the repository
git clone https://github.com/esantos1978-sudo/sugar-landing.git
cd sugar-landing

# 2. Serve it locally (any static server works)
python -m http.server 8000
```

Then open **http://localhost:8000**.

> **Requirements:** a modern browser and an internet connection (Tailwind's CDN build and Google Fonts are loaded remotely). Opening `index.html` directly with `file://` also works for preview.

---

## ☁️ Deployment

The site is hosted on **Vercel** with continuous deployment from `main`:

1. Import the repository into Vercel.
2. **Framework preset:** `Other`.
3. **Build command:** none — leave empty.
4. **Output directory:** repository root.
5. Deploy. Every push triggers a new production build; every pull request gets a preview URL.

Because the output is static, any host (Netlify, Cloudflare Pages, GitHub Pages, S3) would work with zero changes.

---

## 📈 Why It Converts

Design is only valuable when it moves a business metric. These are the deliberate conversion decisions baked into the page:

| Decision | What it solves | Where it lives |
| :--- | :--- | :--- |
| **Preselected size** on every product | Removes a mandatory choice before purchase | `.size-btn.active` |
| **RESERVE with preselected size** | A single tap from interest to the Tally form, carrying model + size — no product page detour | `.reserve-btn`, `js/script.js` |
| **Contextual Toast** (e.g. reservation form not configured) | Instant, unambiguous feedback, announced to screen readers | `#cart-toast` |
| **Thumb-zone bottom nav** | Mobile users never stretch to reach navigation | `.mobile-bottom-nav` |
| **Scarcity messaging** (`NO RESTOCKS`, `0 Restocks`) | Frames the drop as time-sensitive and limited | Ticker / manifesto stats |
| **Quality proof** (`COMING SOON`, `100% Organic Cotton`) | Justifies premium pricing at a glance | Next Drop badges / manifesto stats |
| **Editorial motion** (scroll reveals, marquees) | Guides the eye through the story without a single carousel plugin | `.fade-in`, `IntersectionObserver` |

The page tells a story in a fixed order — **identity → origins → product → next drop → manifesto → social proof** — so the visitor is emotionally primed before seeing a price.

---

## 🗺️ Roadmap

The current build is a complete, conversion-oriented front end on purpose: it validates the brand and the flow before any commerce backend exists. Natural next phases:

- [ ] **Cart drawer + persistence** — promote the existing Toast into a real bag using `localStorage`.
- [ ] **Checkout integration** — Stripe Checkout or Shopify Buy Button, wired to the existing product cards.
- [ ] **Size guide** — accessible modal (`<dialog>`) triggered from each size selector.
- [ ] **Waitlist backend** — persist *Notify Me* signups (email + ESP/webhook) instead of the local 2-second confirmation state.
- [ ] **Content layer** — move products to Markdown/JSON or a headless CMS so drops ship without touching markup.
- [ ] **Production CSS build** — compile Tailwind with the CLI and purge unused utilities to replace the CDN runtime.
- [ ] **Analytics & events** — instrument `reserve_click`, size changes and lookbook engagement.
- [ ] **Social preview** — Open Graph image, favicon set and `sitemap.xml`.

---

## 📄 License & Credits

- **Design & development:** crafted as a public case study for an automation & web development agency.
- **Brand, copy & product photography:** © 2026 **SUGR®**. All rights reserved.
- **Code:** published for review and portfolio purposes. No license is granted for commercial reuse of the SUGR® brand identity or its assets.

---

<div align="center">

### Built with intent. Shipped without bloat.

**Need a storefront like this for your brand?**
Let's turn your drop into a conversion machine.

[![Live Demo](https://img.shields.io/badge/View_Live_Site-FF0099?style=for-the-badge&logo=vercel&logoColor=black)](https://sugar-landing.vercel.app)
[![GitHub](https://img.shields.io/badge/Source_Code-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/esantos1978-sudo/sugar-landing)

<sub>SUGR® — Streetwear E-Commerce Landing · Neo-Brutalism meets high-conversion UX.</sub>

</div>
