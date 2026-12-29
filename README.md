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
