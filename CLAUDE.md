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
├── ruhratna-cart-nudge.php   # Main plugin: hooks, snapshot, AJAX, inline-asset emission
└── assets/
    ├── cart-nudge.js         # IIFE — picks best nudge, builds DOM, binds XOO events
    └── cart-nudge.css        # Styles for the nudge bar (progress bar, message, submessage)
```

### `ruhratna-cart-nudge.php`

- Bootstraps `Ruhratna_Cart_Nudge::init()` which registers a single `wp_footer` hook at **priority 99** plus two AJAX handlers.
- `render_footer()` emits **three things** in order:
  1. `<script id="ruhratna-cart-nudge-data">window.RuhratnaOffers = {...}</script>` — the data payload.
  2. `<style id="ruhratna-cart-nudge-css">...inline CSS...</style>` — file contents read directly from `assets/cart-nudge.css`.
  3. `<script id="ruhratna-cart-nudge">...inline JS...</script>` — file contents read directly from `assets/cart-nudge.js`.
- **Why inline, not `wp_enqueue_*`?** FlyingPress defers/queues enqueued assets, which broke the timing on `xoo_wsc_cart_opened`. Inline output at footer priority 99 lands after WooCommerce/XOO scripts and isn't touched by FlyingPress's optimizer. This is intentional — see §6.
- `get_cart_snapshot()` reads `WC()->cart` once and returns an associative array with all the data the JS needs. It iterates `$cart->get_cart()`, sums `quantity` per product category slug, and sums `line_total` per category slug.
- `get_slabs()` and `get_bundles()` are private static functions that hold the offer config. **Edit these to change offers** (see §7).

### `cart-nudge.js`

- IIFE in strict mode. Binds **only** to `xoo_wsc_cart_opened` (renders from inline data) and `xoo_wsc_cart_updated` (fetches fresh data via AJAX, then renders).
- Does **zero work** on page load except a one-shot `bind()` on `window.load` and a re-render if the side cart is already open at that point.
- `pickBestNudge(state)` is the decision center (see §3).
- `evaluateSlabs()` and `evaluateBundle()` produce nudge objects with `{ saving, unlocked, message, subMessage, progress: { pct, label } }`.
- `injectNudge()` builds the DOM and inserts it before `.xoo-wsc-products`. Removes any prior `#rn-cart-nudge` first.

### `cart-nudge.css`

- Scoped under `.rn-nudge` and friends. No global selectors.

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

Implemented in [cart-nudge.js](ruhratna-cart-nudge/assets/cart-nudge.js) in `pickBestNudge(state)`. In order:

1. **Empty cart** (`cartTotal <= 0`) → return `null` (no nudge).
2. **Only hotpick items in cart** (`hotpickQty > 0` and no non-bundle items) → bundle nudge only. Slabs are irrelevant because pure-hotpick carts are governed by the bundle deal.
3. **Only non-hotpick items in cart** (`hotpickQty === 0` and there are non-bundle items) → slab nudge only.
4. **Mixed cart, bundle completable** (`hotpickQty >= bundle.qty`, currently `>= 5`) → bundle nudge.
5. **Mixed cart, bundle not completable** (`hotpickQty < bundle.qty`) → slab nudge. Don't pester the customer about adding more hotpicks if they're clearly not building a hotpick bundle.

### `hasNonBundleItems` detection

WooCommerce products often have multiple categories assigned (e.g. a hotpick product can also be in `fast-fashion`, `under-1499`, etc.), so a naive "any category slug not in `bundleCategorySlugs`" loop **double-counts** and misclassifies pure-hotpick carts as mixed.

The current logic uses **subtotal comparison**:

```js
var cartSubtotal = max(state.categorySubtotals[*]);
var hasNonBundleItems = (cartSubtotal - hotpickSubtotal) > 1;
```

Why `max`: when a product belongs to multiple categories, its `line_total` is added to each category's subtotal in `get_cart_snapshot()`. The category that captures the full cart spend (typically the broadest one, like `fast-fashion`) ends up equal to the true cart subtotal. Taking the max approximates the true ex-tax cart subtotal without us having to dedupe per-product on the server.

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
- **Two-line message:** primary `13px/600` (700 when unlocked, in dark green); optional `subMessage` is `12px/400 grey`. Only the slab "next slab unlocked" case currently emits a submessage.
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

---

## 7. How to update offers

Both edits are PHP-only. No JS changes needed.

### Add / change a slab

Edit `get_slabs()` in `ruhratna-cart-nudge.php`:

```php
private static function get_slabs() {
    return array(
        array( 'min' => 2000, 'percent' => 10 ),
        array( 'min' => 3000, 'percent' => 15 ),
        array( 'min' => 5000, 'percent' => 20 ),
        // add another tier here
    );
}
```

Slabs are sorted by `min` at runtime, so the order in this array doesn't matter, but keep it ascending for readability.

### Add / change a bundle

Edit `get_bundles()` in `ruhratna-cart-nudge.php`:

```php
private static function get_bundles() {
    return array(
        array(
            'category' => 'hotpicks',  // WooCommerce product_cat slug
            'label'    => 'Hot Pick',  // currently unused in copy; kept for future
            'qty'      => 5,
            'price'    => 1999,
        ),
    );
}
```

The plugin's `pickBestNudge` rules currently assume **one bundle** (uses `bundles[0]` as the hotpick bundle). If a second bundle is added, `pickBestNudge` needs to be revisited — the four-rule decision tree is hardcoded around a single hotpick bundle.

### Don't forget

- **Bump the version** in two places when shipping changes:
  - `Version: X.Y.Z` in the file header docblock.
  - `const VERSION = 'X.Y.Z'` on the class.
- These are used as cache-busters by anything that checks plugin version (and by us in commit messages).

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
