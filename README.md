# ARK Interactive Board — Website

A modern, animated enquiry website for **ARK Interactive Board** with a product
catalogue and one-tap WhatsApp enquiries (pre-filled messages per product).

Fully static — no build step, no backend. Deploy anywhere (GitHub Pages works
out of the box).

## Run locally

```bash
python3 -m http.server 4173
# open http://localhost:4173
```

Or just open `index.html` in a browser.

## Deploy live (GitHub Pages)

1. Push this repo to GitHub.
2. Repo **Settings → Pages** → Source: **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Your site goes live at `https://<user>.github.io/ark-interactiveboard/`.

## WhatsApp enquiries

- Default number: **012-3510815** → links use `https://wa.me/60123510815`
- Every **Enquire** button opens WhatsApp with a pre-written message naming the
  product (e.g. *"I'm interested in the ARK ProBoard 65″…"*).
- The floating WhatsApp button and header/CTA buttons send a general enquiry.
- Change the number any time in **Manage → Site Info**, or edit
  `whatsappNumber` in `js/data-v4.js`.

## Managing products & info (no coding needed)

The **Manage** buttons are **hidden from visitors**. Only the owner sees them,
after logging in via the discreet **Owner Login** link at the very bottom of
the footer (or by visiting the site with `#owner` at the end of the URL).

- **Default owner password: `ark1234`** — please change it after your first
  login under **Manage → Site Info → New owner password** (stored as a hash in
  `js/data-v4.js` / `ownerPasswordHash`). Logout is under **Manage → Backup /
  Restore → Log Out**, or the footer's Logout link.
- Note: on a static site this login runs in the browser — it keeps Manage
  invisible and locked for the public, rather than providing banking-grade
  server security.

After logging in, click **Manage**:

- **Products tab** — add / edit / delete catalogue items: name, size, price,
  badge, specs, colour theme, description and key features. Changes appear on
  the site instantly.
- **Site Info tab** — business name, hero headline/subtitle, WhatsApp number,
  phone display text, email, address/service area and opening hours.
- **Backup / Restore tab** — export your changes as a JSON backup file, import
  it on another device, or reset to the original defaults.

> Changes made in the Manage panel are stored in that browser's
> `localStorage`. To make changes permanent for **all** visitors, either
> commit the exported backup contents into `js/data-v4.js`, or edit
> `js/data-v4.js` directly and push.

## Editing the defaults in code

`js/data-v4.js` holds the default `settings` and `products` catalogue.
Edit values there and commit — that's the source of truth for a fresh deploy.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure & sections |
| `css/main-v4.css` | All styling & animations |
| `js/data-v4.js` | Default products & site settings (edit me!) |
| `js/app-v4.js` | Rendering, filters, WhatsApp links, Manage panel |

## SEO

- Meta description, keywords, robots, canonical URL, Open Graph + Twitter cards (hero image) are in `index.html`.
- Structured data (JSON-LD): LocalBusiness, product ItemList and FAQPage schema in the `<head>`.
- `robots.txt` + `sitemap.xml` sit at the repo root (served by both GitHub Pages and the backend).
- If you move the site to your own domain, update the canonical/OG URLs and the sitemap/robots links to that domain.

## Backend (optional, recommended for live data)

`backend/server.js` is a zero-dependency Node.js server (>=18) that serves this
website **and** an API, so owner edits in Manage apply to *all* visitors
instead of only the editing browser, and WhatsApp form enquiries are also
saved as leads on the server.

```bash
PORT=4747 OWNER_PASSWORD=your-strong-password node backend/server.js
# open http://localhost:4747
```

Endpoints: `GET /api/health`, `GET /api/products`, `GET /api/settings`,
`POST /api/enquiries`, `POST /api/login` (owner token),
`POST|PUT|DELETE /api/products` (auth), `PUT /api/settings` (auth),
`GET /api/enquiries` (auth), `POST /api/reset` (auth).

- Data persists in `backend/data.json` (auto-created from `js/data-v4.js` defaults; git-ignored).
- The front-end auto-detects the backend when served from the same origin and
  falls back to static/local mode on GitHub Pages (which cannot run a server).
- To run it permanently, deploy the repo to any Node host (Render, Railway,
  Fly.io, a VPS…) with env vars `PORT` and a strong `OWNER_PASSWORD`;
  import those same settings into Manage once, then point your domain at it
  (and update the SEO canonical URLs).

## Website Builder (visual editor)

Log in as owner and a **Website Builder** sidebar appears on the left
(collapsible with the ‹ button — reopen it from the edge tab). Click **Edit Page**, then:

- **Click any text** (headings, paragraphs, FAQ, feature cards…) and type —
  edits auto-save. Use **B** / **I** in the toolbar to bold/italicise a selection.
- **Drag to reorder** — use the sidebar's **Page sections (layers) list**
  (drag rows, or ↑ / ↓ buttons), or the on-page ⠿ handles. 👁 hides a section.
- **Drag product cards** on the catalogue to set the product order.
- **Click any picture** (hero, series photos, AI room, product cards) to
  replace it with your own uploaded photo.
- **+ Product** opens Manage, where the product form now has a
  **picture dropzone** (drag & drop or click to browse), plus an image-URL
  field. The Manage product list also supports drag-to-reorder.
- **Reset page** restores the original texts/pictures/layout (products are kept).

Builder changes are stored with the site settings: in your browser
(localStorage) and — when the backend is running — on the server, so
visitors see the edited page too.
