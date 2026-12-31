# Reddyagency — Milk Store Business Management

*Your dairy business, streamlined.*

A fast, mobile-first point-of-sale and inventory app for milk stores, built with vanilla HTML, CSS and JavaScript (no framework, no build step) on top of [Supabase](https://supabase.com) for login and a shared cloud database.

## Features
- **Checkout (POS):** tap products to build a sale, cash / UPI / card / credit, optional tax, stock deducted automatically.
- **Products & inventory:** add/edit products, low-stock alerts, fractional stock (e.g. 2.5 kg), logged stock adjustments (received, damaged, expired, returned, correction), archive products that have sales history.
- **Dashboard:** today's and this month's sales and profit, margin, 14-day sales chart, low stock, today's top sellers.
- **Reports:** filter by date range (incl. custom), product, category and payment method; views for individual sales, daily and monthly summaries, profit by category and product performance. Delete a sale (stock is restored) with 5-second undo.
- **Suppliers:** contact details and the products each supplier provides.
- **Data tools:** sales and inventory CSV export (for accounting), full JSON backup, import of products/suppliers with validation, reset all data.
- **Settings:** business name, currency symbol and tax % (shared by all devices); privacy mode to hide profit on a device.
- **Themes:** Night Glass (dark) or Milk Store (light, milk-white and carton blue), switchable from the header on any device.
- **Roles:** admin and staff, enforced by the database.

> **Internet required.** Data lives in Supabase so every device sees the same stock and sales. The app shows a banner and blocks checkout while offline instead of risking out-of-sync stock.

## Database Setup (Supabase)
1. Create a Supabase project and put its URL and publishable (anon) key in `storage.js`.
2. In the Supabase SQL Editor run `supabase_schema.sql` (new projects only), then every file in `migrations/` in order:
   - `001_security_and_atomic_sales.sql` — role-based security, atomic sales, soft-delete + undo
   - `002_stock_adjustments_tax_settings.sql` — stock adjustments, tax, shared store settings, product archiving

   Existing projects: run only the migrations you haven't run yet. Each migration is safe to re-run.
3. **Authentication → Sign In / Providers:** turn off "Allow new users to sign up", then create staff accounts yourself under Authentication → Users.
4. Make your first user an admin:
   ```sql
   UPDATE profiles SET role = 'admin' WHERE email = 'you@example.com';
   ```

### Roles
| Action | Staff | Admin |
|---|---|---|
| Checkout / create sales | ✅ | ✅ |
| View dashboard, products, reports | ✅ | ✅ |
| Add/edit/archive products, adjust stock | ❌ | ✅ |
| Manage suppliers | ❌ | ✅ |
| Delete / undo-delete sales | ❌ | ✅ |
| Store settings, import/export, reset data, change roles | ❌ | ✅ |

These rules are enforced by the database (Row Level Security + `SECURITY DEFINER` functions), not just hidden in the UI. Sale prices and tax are calculated by the database from the current product prices.

## Running Locally
Any static file server works, for example:
```bash
python -m http.server 8080
```
Then open http://localhost:8080 and log in with a Supabase user.

## Project Structure
| File | Purpose |
|---|---|
| `index.html` | Page layout, views and modals |
| `styles.css` | Night Glass and Milk Store themes (tokens from `BrandGuidelines.md`), responsive layout |
| `app.js` | UI logic: navigation, views, checkout, reports, settings, modals |
| `storage.js` | Supabase data access (`DB` object) |
| `utils.js` | Formatting, CSV, validation, toast helpers |
| `supabase_schema.sql` | Base tables |
| `migrations/` | Security, functions and later schema changes |
| `BrandGuidelines.md` | Colours, typography, components |
| `Prompt1.md` | Original product specification |

## Notes on the original spec (`Prompt1.md`)
The spec describes an offline, `localStorage`-only app. The project has since moved to Supabase for multi-device use with logins, so:
- business data is in Supabase instead of `localStorage` (only the per-device privacy setting uses `localStorage`);
- the app needs an internet connection (see above);
- schema changes are versioned SQL files in `migrations/` instead of a JavaScript `migrate()` function.
