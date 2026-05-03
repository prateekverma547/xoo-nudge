# CLAUDE.md — Ruhratna Cart Nudge

Reference for future Claude Code sessions on this project.

---

## 1. Project overview

**Plugin:** Ruhratna Cart Nudge
**Slug / folder:** `ruhratna-cart-nudge`
**Repo location (dev):** `/Users/admin/Xoo-Nudge/ruhratna-cart-nudge/`
**Deployed location:** `/wp-content/plugins/ruhratna-cart-nudge/` on the Ruhratna WordPress site (Kinsta-hosted).

**Purpose:** Show a single best-offer nudge inside the XOO Side Cart so customers see what they need to add to unlock the next discount tier or bundle deal. Helps push AOV without requiring custom checkout work.

**Stack context:**
- **WordPress + WooCommerce** — standard install.
- **XOO Side Cart** — the off-canvas cart drawer. Fires `xoo_wsc_cart_opened` and `xoo_wsc_cart_updated` jQuery events on `document.body`.
- **Shiprocket Checkout** — handles the actual discount application at checkout. The plugin **never touches WooCommerce cart totals**; it only displays informational nudges. All copy says "will be applied at checkout" because the price the customer sees in the side cart is the pre-discount price.
- **FlyingPress** — page cache + asset optimizer running on the site. Aggressively defers enqueued JS and CSS, which is why this plugin inlines both (see §2).

---

## 2. Architecture

```
ruhratna-cart-nudge/
├── ruhratna-cart-nudge.php                         # Main plugin: hooks, snapshot, AJAX, inline-asset emission
├── includes/
│   └── class-ruhratna-cart-nudge-admin.php         # Admin class (menu, asset enqueue, bundles + slabs pages, save handlers)
└── assets/
    ├── cart-nudge.js                               # IIFE — picks best nudge, builds DOM, binds XOO events
    ├── cart-nudge.css                              # Styles for the nudge bar (progress bar, message, submessage)
    ├── admin.js                                    # Admin-only jQuery (dynamic step rows, add/delete bundle, add/delete slab)
    └── admin.css                                   # Admin-only styles
```

### `ruhratna-cart-nudge.php`

- Bootstraps `Ruhratna_Cart_Nudge::init()` which registers a single `wp_footer` hook at **priority 99** plus two AJAX handlers.
- `render_footer()` emits **three things** in order:
  1. `<script id="ruhratna-cart-nudge-data">window.RuhratnaOffers = {...}</script>` — the data payload.
  2. `<style id="ruhratna-cart-nudge-css">...inline CSS...</style>` — file contents read directly from `assets/cart-nudge.css`.
  3. `<script id="ruhratna-cart-nudge">...inline JS...</script>` — file contents read directly from `assets/cart-nudge.js`.
- **Why inline, not `wp_enqueue_*`?** FlyingPress defers/queues enqueued assets, which broke the timing on `xoo_wsc_cart_opened`. Inline output at footer priority 99 lands after WooCommerce/XOO scripts and isn't touched by FlyingPress's optimizer. This is intentional — see §6.
- `get_cart_snapshot()` reads `WC()->cart` once and returns an associative array with all the data the JS needs. It iterates `$cart->get_cart()`, sums `quantity` per product category slug, and sums `line_total` per category slug.
- `get_slabs()` and `get_bundles()` now read from `get_option( 'ruhratna_nudge_slabs', $defaults )` and `get_option( 'ruhratna_nudge_bundles', $defaults )` respectively. The hardcoded arrays inside each method are **defaults / fallbacks** used only when the WP option doesn't exist yet — the day-to-day source of truth is the database, configured via the admin UI (see §7).
- Defines a `RUHRATNA_NUDGE_PLUGIN_FILE` constant near the top so other modules (notably the admin class) can resolve plugin asset URLs without fragile `dirname()` chains.
- Loads the admin class inside an `if ( is_admin() )` gate at the bottom of the file. Nothing admin-related is required or instantiated on the frontend.

### `cart-nudge.js`

- IIFE in strict mode. Binds **only** to `xoo_wsc_cart_opened` (renders from inline data) and `xoo_wsc_cart_updated` (fetches fresh data via AJAX, then renders).
- Does **zero work** on page load except a one-shot `bind()` on `window.load` and a re-render if the side cart is already open at that point.
- `pickBestNudge(state)` is the decision center (see §3).
- `evaluateSlabs()` and `evaluateBundle()` produce nudge objects with `{ saving, unlocked, message, subMessage, progress: { pct, label } }`.
- `injectNudge()` builds the DOM and inserts it before `.xoo-wsc-products`. Removes any prior `#rn-cart-nudge` first.

### `cart-nudge.css`

- Scoped under `.rn-nudge` and friends. No global selectors.

### `includes/class-ruhratna-cart-nudge-admin.php`

- Loaded only when `is_admin()` is true (gated in the main plugin file). Nothing here ever runs on the frontend.
- Registers the **XOO Nudge** top-level menu (`dashicons-tag`) with two submenus: **Bundles** and **Slabs**. Both pages require the `manage_options` capability.
- Pages render their own forms (POST to the same URL); save handlers run inline at the top of each page render so the redisplay reflects the just-saved state.
- Save flow: nonce check (`ruhratna_save_bundles` / `ruhratna_save_slabs`) → capability check → sanitization (`sanitize_title` / `sanitize_text_field` / `(int)` / `(float)` with `0..100` clamp on slab percent) → `update_option()` → success notice via `add_settings_error('ruhratna_nudge', …, 'updated')`.
- Holds a **duplicated copy** of the slab and bundle defaults inside `default_slabs()` / `default_bundles()`. These mirror the arrays in `Ruhratna_Cart_Nudge::get_slabs()` / `::get_bundles()` and are used to pre-populate the admin form on a first-time visit (when the WP option doesn't exist yet) so a user clicking "Save" without edits doesn't accidentally blank out the live offer config. **Keep these in sync with the main plugin file.**
- Asset enqueue is gated on `$_GET['page']` matching one of our two slugs, so admin assets never load on other admin screens.

### `assets/admin.css` and `assets/admin.js`

- Loaded only on the XOO Nudge admin pages via `wp_enqueue_*`. Standard WP admin styling — no external CSS frameworks.
- `admin.js` (jQuery) handles: dynamic step-row sync when bundle qty changes (adds/removes rows, relabels last row "Unlocked state"), add/delete bundle, add/delete slab. Indices for new rows are computed as `max(existing data-index) + 1` so they survive mid-list deletes.

### AJAX endpoint

- Action: `ruhratna_get_cart_counts`
- Registered for both `wp_ajax_*` and `wp_ajax_nopriv_*` (guests need it too).
- Nonce: `ruhratna_cart_nudge` (passed in payload as `nonce`, validated with `check_ajax_referer`).
- Fires only on `xoo_wsc_cart_updated` — not on page load, not on cart open. The opened event uses the inline `window.RuhratnaOffers` snapshot directly.
- Returns: `{ cartTotal, counts, categorySubtotals, bundleCategorySlugs }`.

---

## 3. Offer logic

> ⚠️ **CRITICAL: Slab thresholds and bundle prices here must always match Shiprocket discount config exactly. Mismatch = customers see wrong discount at checkout.**

Two offer types live side by side:

- **Slab discounts** — based on cart subtotal. Currently `₹2000 → 10%`, `₹3000 → 15%`, `₹5000 → 20%`.
- **Bundle offer** — based on quantity in a specific WooCommerce category. Currently the `hotpicks` category, buy 5 for `₹1999`.

**Critical invariant: we never modify cart totals.** Discounts are applied by Shiprocket on the checkout page. The plugin's job is purely to surface "you'll save X if you add Y" messaging.

### `pickBestNudge()` decision rules

Implemented in [cart-nudge.js](ruhratna-cart-nudge/assets/cart-nudge.js) in `pickBestNudge(state)`. As of Session 4 the function **loops every bundle** in `offers.bundles` (no longer hardcoded to `bundles[0]`) and picks the best candidate by `evaluateBundle().saving`.

For each bundle, two classifications:
- **Candidate** — cart has at least 1 item from that bundle's category (`haveQty >= 1`).
- **Completable** — cart has enough to unlock the deal (`haveQty >= bundle.qty`). All completable bundles are also candidates.

Decision order:

1. **Empty cart** (`cartTotal <= 0`) → return `null` (no nudge).
2. **No bundle candidates at all** → slab nudge only.
3. **One or more completable bundles** → return the completable bundle with the **highest `evaluateBundle().saving`**, regardless of whether the cart is pure-bundle or mixed.
4. **Candidates exist but none completable, pure-bundle cart** (no non-bundle items per the generalised `hasNonBundleItems` check below) → return the in-progress candidate with the **highest `evaluateBundle().saving`**. Don't pester with slabs in a cart that's clearly building a bundle.
5. **Candidates exist but none completable, mixed cart** → slab nudge.

This preserves the v1.3 behaviour for the single-bundle case (the original 5 rules collapse into the new 5 rules when `bundles.length === 1`) and adds correct behaviour when 2+ bundles are configured via the admin UI.

### `hasNonBundleItems` detection

WooCommerce products often have multiple categories assigned (e.g. a hotpick product can also be in `fast-fashion`, `under-1499`, etc.), so a naive "any category slug not in `bundleCategorySlugs`" loop **double-counts** and misclassifies pure-bundle carts as mixed.

The current logic uses **subtotal comparison**, generalised across all bundles:

```js
var cartSubtotal = max(state.categorySubtotals[*]);
var bundleSubtotalsSum = sum(state.categorySubtotals[bundle.category] for bundle in offers.bundles);
var hasNonBundleItems = (cartSubtotal - bundleSubtotalsSum) > 1;
```

Why `max` for `cartSubtotal`: when a product belongs to multiple categories, its `line_total` is added to each category's subtotal in `get_cart_snapshot()`. The category that captures the full cart spend (typically the broadest one, like `fast-fashion`) ends up equal to the true cart subtotal. Taking the max approximates the true ex-tax cart subtotal without us having to dedupe per-product on the server.

Why `sum` for the bundle side: each bundle's category subtotal sums the line totals of products in that category. Summing across all bundle categories assumes **bundle categories are disjoint at the product level** — i.e. no single product is tagged in two distinct bundle categories. This holds for the current taxonomy (one bundle, one category) and any future bundles that target distinct WooCommerce categories. If two bundles ever overlap (e.g. a "hotpicks" product that is also explicitly in a "buy-2-at-999" category), the sum will over-count and `hasNonBundleItems` will incorrectly return false in mixed carts, suppressing the slab nudge. See §6.

The `> 1` slack absorbs floating-point rounding. Anything above ₹1 difference is treated as real non-bundle spend.

### Tax mismatch (known, handled)

- `cartTotal` is **inc-tax** (`get_subtotal() + get_subtotal_tax()` on the PHP side) so it matches what the customer reads on screen.
- `categorySubtotals` is **ex-tax** (`line_total` from `WC_Cart::get_cart()`).

This means `cartTotal !== sum(categorySubtotals)`. The slab logic uses `cartTotal` so that the progress bar matches what the customer sees. The `hasNonBundleItems` check uses `cartSubtotal` (max of `categorySubtotals`) compared against `hotpickSubtotal` so both sides of that comparison are ex-tax — that's the "fair comparison" the inline comment references.

---

## 4. Data flow

### Page load

1. `wp_footer` priority 99 → `render_footer()` runs.
2. PHP calls `get_cart_snapshot()` once. Builds:
   ```php
   [
     'cartTotal'           => float,  // inc-tax
     'categoryCounts'      => array,  // slug => qty
     'categorySubtotals'   => array,  // slug => sum of line_total (ex-tax)
     'bundleCategorySlugs' => array,  // ['hotpicks', ...] from get_bundles()
   ]
   ```
3. Wrapped into `window.RuhratnaOffers`:
   ```js
   {
     cartTotal, categoryCounts, categorySubtotals, bundleCategorySlugs,
     slabs,    // [{min, percent}, ...]
     bundles,  // [{category, label, qty, price}, ...]
     currency, // '₹'
     ajaxUrl,  // admin-ajax.php
     nonce,    // 'ruhratna_cart_nudge'
   }
   ```
4. Inline CSS, then inline JS, are emitted right after.
5. JS waits for `window.load` and binds.

### Cart opened

- `xoo_wsc_cart_opened` → `renderFromCurrentOffers()` reads the inline payload (no AJAX) and injects the nudge.
- This is fast because the inline data is already correct for the cart state at page render.

### Cart updated (qty change, item added/removed)

- `xoo_wsc_cart_updated` → `refreshFromServer()` POSTs to `admin-ajax.php?action=ruhratna_get_cart_counts`.
- Response updates `offers.cartTotal`, `offers.categoryCounts`, `offers.categorySubtotals`, `offers.bundleCategorySlugs` in place.
- Then `renderFromCurrentOffers()` runs.

---

## 5. UI

- **Anchor:** injected via `insertAdjacentElement('beforebegin')` on `.xoo-wsc-products` (the cart items list). This places the nudge **at the very top of the side cart**, above the items.
- **Structure:**
  ```html
  <div id="rn-cart-nudge" class="rn-nudge rn-nudge--progress|--unlocked">
    <div class="rn-progress-row">
      <div class="rn-progress-bar-wrap"><div class="rn-progress-bar-fill" style="width: X%"></div></div>
      <span class="rn-progress-label">2,649/3,000</span>
    </div>
    <div class="rn-nudge-message">primary message (bold)</div>
    <div class="rn-nudge-submessage">optional secondary line (grey, lighter)</div>
  </div>
  ```
- **Inline progress row:** flex layout `[bar ████░░░] label`. Bar is `flex: 1`, label `flex-shrink: 0`.
- **Two-line message:** primary `13px/600` (700 when unlocked, in dark green); optional `subMessage` is `12px/400 grey`. Several cases emit a submessage today: the slab "below first slab" case (lists upcoming slabs), the slab "next slab unlocked" case (upgrade prompt), and any bundle whose configured `bundle.steps[stepIndex].secondary` is non-empty.
- **Bundle copy is admin-driven.** `evaluateBundle()` reads `message` from `bundle.steps[stepIndex].primary` and `subMessage` from `bundle.steps[stepIndex].secondary`, where `stepIndex = unlocked ? (qty - 1) : (have - 1)`. If `bundle.steps` is missing, the indexed entry doesn't exist, or `step.primary` is empty, it falls back to the original hardcoded "Almost there!… 🛍️" / "🎉 Any N pieces @ …" strings. Step rows are configured per bundle in WP Admin → XOO Nudge → Bundles (one row per qty value, last row = unlocked state).
- **State colors:**
  - In-progress (`.rn-nudge--progress`): amber bar `#F0C060`, dark amber message `#7A4F00`.
  - Unlocked (`.rn-nudge--unlocked`): green bar `#68D391`, dark green message `#1A4731`.
- **Animation:** opacity 0 + `translateY(-4px)` → opacity 1 + `translateY(0)` via `.rn-nudge--visible` toggled inside a double-`requestAnimationFrame`.

### XOO selectors of interest

- `.xoo-wsc-products` — cart items list. **Current injection anchor.**
- `.xoo-wsc-basket` — the wider basket container. Used briefly during redesign; not the current anchor.
- `.xoo-wsc-ft-buttons-cont` — footer button container (where the checkout button lives). Was the original v1.0 anchor; now unused, but kept here as a reference if anyone considers reverting to a footer-position nudge.

---

## 6. Known issues / watch out

- **FlyingPress will eat enqueued assets.** Do not switch the JS/CSS to `wp_enqueue_script`/`wp_enqueue_style`. They must stay inlined via `file_get_contents()` in `render_footer()`. If you have to debug timing, suspect FlyingPress first.
- **WooCommerce products commonly have multiple categories.** A hotpick product is also in `fast-fashion`, `under-1499`, etc. This breaks the obvious "loop categoryCounts and check non-bundle slugs" approach. The plugin sidesteps this with subtotal comparison — if you change `hasNonBundleItems`, re-read §3 first.
- **Tax accounting differs between fields.** `cartTotal` is inc-tax, `categorySubtotals` is ex-tax. Don't compare them directly. Slab math uses `cartTotal`; bundle/mixed-cart detection uses `categorySubtotals` only.
- **AJAX nonce.** The handler calls `check_ajax_referer( 'ruhratna_cart_nudge', 'nonce', false )` — the `false` means it returns rather than `wp_die`. JS `refreshFromServer` falls back to `renderFromCurrentOffers()` on any failure, so a stale nonce won't blank the UI.
- **`window.RuhratnaOffers.bundleCategorySlugs` is a flat array of slugs.** The PHP snapshot also initializes it to `[]` even on the early-return path (when `WC()->cart` is unavailable), so `$payload['bundleCategorySlugs']` is always defined.
- **No polling, no MutationObserver.** Performance is intentionally minimal — the plugin only does work in response to XOO events.
- **`pickBestNudge()` hardcodes `bundles[0]` as the hotpick bundle.** If a second bundle is added to `get_bundles()`, `pickBestNudge()` must be rewritten to loop all bundles.
- **JS is deliberately ES5 style** (`var`, `function(){}`, no arrow functions, no template strings). Keep it ES5 — XOO and WC use older jQuery footprint and Indian mobile browsers need broad compatibility.
- **Multi-bundle category overlap.** `pickBestNudge()` computes `hasNonBundleItems` by summing `categorySubtotals[bundle.category]` across every bundle. This assumes bundle categories are **disjoint at the product level** — i.e. no single product is tagged in two distinct bundle categories. If two bundles ever target overlapping product categories, the sum will over-count and `hasNonBundleItems` will incorrectly return `false` in mixed carts, which suppresses the slab nudge when it should appear. If you add a second bundle with overlapping products, revisit the sum-vs-max trade-off in `pickBestNudge()`.
- **Nudge missing on fresh-page navigation.** When a user navigates to a new page and opens the side cart **without modifying it**, the nudge sometimes does not appear. `xoo_wsc_cart_opened` fires before our JS has finished binding on a fresh page load, so the initial render is missed. Workaround today: any cart update (qty change, add/remove) re-renders correctly. To be fixed in a future session — likely options: bind earlier, listen on `DOMContentLoaded` and check if the cart is already open, or have `bind()` fire `renderFromCurrentOffers()` once whenever the cart drawer is currently visible.

---

## 7. How to update offers

**Primary path: WP Admin → XOO Nudge.** The two submenus (**Bundles** and **Slabs**) write directly to the `ruhratna_nudge_bundles` and `ruhratna_nudge_slabs` options, which `Ruhratna_Cart_Nudge::get_bundles()` / `::get_slabs()` read on every request. No PHP edits, no FTP upload, no version bump needed for an offer-config change.

### Add / change a slab (recommended)

WP Admin → XOO Nudge → Slabs. Click **+ Add slab**, fill in min cart value (₹) and discount %, **Save slabs**. Delete unwanted slabs with the per-row delete link. Slabs are sorted ascending by `min` server-side on save.

### Add / change a bundle (recommended)

WP Admin → XOO Nudge → Bundles. Click **+ Add bundle**, fill in category slug (the WooCommerce `product_cat` slug, e.g. `hotpicks`), display label, bundle quantity, and flat price. The **step messages** table grows/shrinks as you change the qty field — fill in the primary and secondary message for each step (one row per qty value, the last row is the unlocked state shown when the customer reaches `bundle.qty` items). **Save bundles**.

The frontend's `pickBestNudge` now loops every configured bundle (Session 4), so adding a second or third bundle Just Works — no JS change needed.

### PHP fallback defaults (reference only)

`get_slabs()` and `get_bundles()` in [ruhratna-cart-nudge.php](ruhratna-cart-nudge/ruhratna-cart-nudge.php) hold a hardcoded array as the second argument to `get_option()`. These defaults are returned **only when the WP option doesn't exist** (e.g. on a fresh install before any admin save). Once an admin saves either page, the DB option takes over and the PHP defaults are never read again.

The admin class also keeps a duplicated copy of these defaults in `Ruhratna_Cart_Nudge_Admin::default_slabs()` / `::default_bundles()` to pre-populate the form on a first-time visit. **If you change the PHP defaults, also update the admin-class duplicates** — the comment in [class-ruhratna-cart-nudge-admin.php](ruhratna-cart-nudge/includes/class-ruhratna-cart-nudge-admin.php) flags this.

### Don't forget

- **Bump the version** in two places when shipping a *code* change (see §9 for what counts):
  - `Version: X.Y.Z` in the file header docblock.
  - `const VERSION = 'X.Y.Z'` on the class.
- These are used as cache-busters by anything that checks plugin version (and by us in commit messages).
- **Pure offer-config changes via the admin UI do NOT need a version bump** — they're database edits, not code.

---

## 8. Deployment

1. Upload the `ruhratna-cart-nudge/` folder via FTP/SFTP to `/wp-content/plugins/ruhratna-cart-nudge/` on the Ruhratna site.
2. **Clear FlyingPress cache** (Tools → FlyingPress → Purge All).
3. **Clear Kinsta cache** (Kinsta MU plugin admin bar → Clear Cache).
4. Test in a private window with `?hi` or any cache-bypass query parameter to confirm fresh assets.
5. Open the side cart, change quantity, add/remove items — verify the nudge updates correctly for both pure and mixed carts.
6. Check browser console for any errors. The script should be visible inline as `<script id="ruhratna-cart-nudge">…</script>` in the page source.

If the nudge doesn't appear:
- Confirm `window.RuhratnaOffers` exists in the console.
- Confirm `.xoo-wsc-products` is in the DOM when the cart opens.
- Confirm jQuery is loaded (XOO's events require it).
- Confirm caches are actually cleared (FlyingPress sometimes serves stale optimized HTML).

---

## 9. Version conventions

- **Always bump both** the `Plugin Name` header `Version:` line and the `const VERSION` on the class — together, in the same commit.
- **Format:**
  - `v1.0.0 → v1.1.0` for logic changes (new behavior, decision-rule changes, UI redesigns, new fields).
  - `v1.0.0 → v1.0.1` for fixes (typo, copy tweak, bug fix that doesn't change behavior contract).
- Commit messages follow the format already used on `master`: a one-line title `Ruhratna Cart Nudge vX.Y` followed by a blank line and a short body explaining what changed and why.

### Version log

- **v1.3.0 → v1.4.0** — Added admin UI for bundles and slabs, DB-backed config via WP options, bundle step messages, multi-bundle support in `pickBestNudge`.

---

## 10. Testing checklist

- **No local WP install. No automated test suite.** All testing is manual on the live site (or staging if one exists).
- **Workflow:** edit locally → FTP upload to `/wp-content/plugins/ruhratna-cart-nudge/` → clear FlyingPress cache → clear Kinsta cache → open the site in a private window with a `?hi` (or any) cache-bypass query parameter.
- **Test cases to walk through after any logic change:**
  1. **Empty cart** — open the side cart with nothing in it. Expect: no nudge.
  2. **Hotpicks only** — add 1–4 hotpick items, no other categories. Expect: bundle nudge ("Add N more pieces…").
  3. **Hotpicks only, bundle complete** — add 5+ hotpicks. Expect: bundle nudge in unlocked state ("Any 5 pieces @ ₹1,999…").
  4. **Non-hotpicks only** — add items from any category that isn't `hotpicks`. Expect: slab nudge for the next slab tier.
  5. **Mixed cart, bundle not completable** — e.g. 2 hotpicks + 1 non-hotpick. Expect: slab nudge (bundle ignored because qty < 5).
  6. **Mixed cart, bundle completable** — e.g. 5 hotpicks + 1 non-hotpick. Expect: bundle nudge.
  7. **Max slab** — push cart subtotal over the highest slab threshold. Expect: "Best deal — X% off…" with a full progress bar.
- After each change, also check the browser console for JS errors and confirm `xoo_wsc_cart_updated` triggers a re-render (qty change in the side cart).

### Multi-bundle test cases (regression suite for Session 4)

Once a second bundle is configured (suggested test bundle: category `buy-two-at-999`, qty `2`, flat price `₹999`, with two step rows), walk through:

1. **Bundle #2 in progress** — add 1 item from the `buy-two-at-999` category, nothing else. Expect: bundle #2's Step 1 message ("…add 1 more…").
2. **Bundle #2 unlocked** — add 2 items from `buy-two-at-999`. Expect: bundle #2's unlocked-state message and a full progress bar.
3. **Bundle #2 mixed with non-bundle items** — 1 `buy-two-at-999` item + 1 non-bundle category item. Expect: slab nudge (bundle #2 is a candidate but not completable, mixed cart → slab per §3 rule 5).
4. **Both bundles completable simultaneously** — 5 hotpicks + 2 `buy-two-at-999`. Expect: whichever bundle has the higher `evaluateBundle().saving` wins (typically hotpicks given its larger projected normal price; verify the message in the side cart).
5. **One bundle completable, one in-progress** — 5 hotpicks + 1 `buy-two-at-999`. Expect: hotpicks unlocked message (rule 3 — completable bundles take priority over in-progress ones, even mixed).
