(function () {
	'use strict';

	var NUDGE_ID = 'rn-cart-nudge';
	var ANCHOR_SELECTOR = '.xoo-wsc-products';

	function getOffers() {
		return window.RuhratnaOffers || null;
	}

	function formatINR(value) {
		var offers = getOffers();
		var currency = (offers && offers.currency) ? offers.currency : '₹';
		var n = Math.max(0, Math.round(Number(value) || 0));
		var s = n.toString();
		// Indian numbering format: 1,23,456
		var lastThree = s.slice(-3);
		var rest = s.slice(0, -3);
		if (rest) {
			lastThree = ',' + lastThree;
			rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
		}
		return currency + rest + lastThree;
	}

	/**
	 * Decide best slab nudge.
	 * Returns { saving, message, unlocked } or null.
	 */
	function evaluateSlabs(cartTotal, slabs) {
		if (!Array.isArray(slabs) || slabs.length === 0) {
			return null;
		}
		var sorted = slabs.slice().sort(function (a, b) { return a.min - b.min; });

		var currentIdx = -1;
		for (var i = 0; i < sorted.length; i++) {
			if (cartTotal >= sorted[i].min) {
				currentIdx = i;
			}
		}

		if (currentIdx === -1) {
			// No slab unlocked yet — nudge toward the first.
			var first = sorted[0];
			var diff = first.min - cartTotal;
			var potentialSaving = first.min * (first.percent / 100);
			return {
				saving: potentialSaving,
				unlocked: false,
				message: 'You\'re ' + formatINR(diff) + ' away from ' + first.percent + '% off your entire order! 🎉',
				subMessage: null,
				progress: {
					pct: Math.min((cartTotal / first.min) * 100, 100),
					label: formatINR(cartTotal) + '/' + formatINR(first.min)
				}
			};
		}

		var current = sorted[currentIdx];
		var next = sorted[currentIdx + 1];

		if (next) {
			var diffNext = next.min - cartTotal;
			var potentialNextSaving = (cartTotal + diffNext) * (next.percent / 100);
			return {
				saving: potentialNextSaving,
				unlocked: true,
				message: '🎉 ' + current.percent + '% off will be applied at checkout!',
				subMessage: 'Add ' + formatINR(diffNext) + ' more to upgrade to ' + next.percent + '% off',
				progress: {
					pct: Math.min(((cartTotal - current.min) / (next.min - current.min)) * 100, 100),
					label: formatINR(cartTotal) + '/' + formatINR(next.min)
				}
			};
		}

		// At max slab — saving is current slab on current cart.
		var maxSaving = cartTotal * (current.percent / 100);
		return {
			saving: maxSaving,
			unlocked: true,
			maxed: true,
			message: '🎉 Best deal — ' + current.percent + '% off will be applied at checkout',
			subMessage: null,
			progress: {
				pct: 100,
				label: formatINR(cartTotal)
			}
		};
	}

	/**
	 * Decide best bundle nudge.
	 * Only returns a candidate if user already has at least 1 item from category.
	 */
	function evaluateBundle(bundle, categoryCounts, state) {
		if (!bundle || !bundle.category) {
			return null;
		}
		var have = (categoryCounts && categoryCounts[bundle.category]) ? categoryCounts[bundle.category] : 0;
		if (have < 1) {
			return null;
		}

		var qty = Number(bundle.qty) || 0;
		var price = Number(bundle.price) || 0;
		var currentSubtotal = (state.categorySubtotals &&
			state.categorySubtotals[bundle.category])
			? state.categorySubtotals[bundle.category] : 0;

		// Project full bundle value based on average item price
		var avgItemPrice = have > 0 ? (currentSubtotal / have) : 0;
		var projectedNormal = avgItemPrice * qty;
		var saving = Math.max(0, projectedNormal - price);

		var bundleProgress = {
			pct: Math.min((have / qty) * 100, 100),
			label: have + '/' + qty
		};

		if (have >= qty) {
			return {
				saving: saving,
				unlocked: true,
				message: '🎉 Any ' + qty + ' pieces @ ' + formatINR(price) + ' will be applied at checkout',
				subMessage: null,
				progress: bundleProgress
			};
		}

		var need = qty - have;
		return {
			saving: saving,
			unlocked: false,
			message: 'Almost there! Add ' + need + ' more piece' + (need === 1 ? '' : 's') + ' to unlock any ' + qty + ' @ ' + formatINR(price) + ' 🛍️',
			subMessage: null,
			progress: bundleProgress
		};
	}

	function pickBestNudge(state) {
		var offers = getOffers();
		if (!offers) return null;

		var cartTotal = state.cartTotal;
		var categoryCounts = state.categoryCounts || {};
		var bundles = Array.isArray(offers.bundles) ? offers.bundles : [];
		var slabs = offers.slabs || [];

		// Rule 1 — Empty cart, show nothing
		if (cartTotal <= 0) return null;

		// Check hotpick qty in cart
		var hotpickBundle = bundles.length > 0 ? bundles[0] : null;
		var hotpickQty = hotpickBundle ?
			(categoryCounts[hotpickBundle.category] || 0) : 0;

		// Check if cart has ANY non-hotpick items
		var hotpickSubtotal = (state.categorySubtotals &&
			state.categorySubtotals[hotpickBundle.category])
			? state.categorySubtotals[hotpickBundle.category] : 0;

		// Add tax back to hotpickSubtotal for fair comparison
		// cartTotal is inc-tax, categorySubtotals is ex-tax
		// Use ratio: if hotpickSubtotal covers full cartTotal ex-tax, no non-bundle items
		var cartSubtotal = 0;
		for (var s in state.categorySubtotals) {
			if (state.categorySubtotals[s] > cartSubtotal) {
				cartSubtotal = state.categorySubtotals[s];
			}
		}
		var hasNonBundleItems = (cartSubtotal - hotpickSubtotal) > 1;

		// Rule 2 — Only hotpick items in cart
		// Show bundle nudge only, ignore slab
		if (hotpickQty > 0 && !hasNonBundleItems) {
			return evaluateBundle(hotpickBundle, categoryCounts, state);
		}

		// Rule 3 — Only non-hotpick items in cart
		// Show slab nudge only, ignore bundle
		if (hotpickQty === 0 && hasNonBundleItems) {
			return evaluateSlabs(cartTotal, slabs);
		}

		// Rule 4 — Mixed cart
		// Only show bundle if EXACTLY bundle qty hotpicks are in cart
		// Otherwise show slab only
		if (hotpickQty >= hotpickBundle.qty) {
			return evaluateBundle(hotpickBundle, categoryCounts, state);
		} else {
			return evaluateSlabs(cartTotal, slabs);
		}
	}

	function removeExisting() {
		var existing = document.getElementById(NUDGE_ID);
		if (existing && existing.parentNode) {
			existing.parentNode.removeChild(existing);
		}
	}

	function injectNudge(nudge) {
		removeExisting();

		if (!nudge) {
			return;
		}

		var anchor = document.querySelector(ANCHOR_SELECTOR);
		if (!anchor) {
			return;
		}

		var progress = nudge.progress || { pct: 0, label: '' };
		var pct = Math.max(0, Math.min(100, Number(progress.pct) || 0));

		var el = document.createElement('div');
		el.id = NUDGE_ID;
		el.className = 'rn-nudge ' + (nudge.unlocked ? 'rn-nudge--unlocked' : 'rn-nudge--progress');

		var row = document.createElement('div');
		row.className = 'rn-progress-row';

		var barWrap = document.createElement('div');
		barWrap.className = 'rn-progress-bar-wrap';
		var barFill = document.createElement('div');
		barFill.className = 'rn-progress-bar-fill';
		barFill.style.width = pct + '%';
		barWrap.appendChild(barFill);
		row.appendChild(barWrap);

		var label = document.createElement('span');
		label.className = 'rn-progress-label';
		label.textContent = progress.label || '';
		row.appendChild(label);

		el.appendChild(row);

		var msg = document.createElement('div');
		msg.className = 'rn-nudge-message';
		msg.textContent = nudge.message;
		el.appendChild(msg);

		if (nudge.subMessage) {
			var sub = document.createElement('div');
			sub.className = 'rn-nudge-submessage';
			sub.textContent = nudge.subMessage;
			el.appendChild(sub);
		}

		anchor.insertAdjacentElement('beforebegin', el);

		requestAnimationFrame(function () {
			requestAnimationFrame(function () {
				el.classList.add('rn-nudge--visible');
			});
		});
	}

	function renderFromCurrentOffers() {
		var offers = getOffers();
		if (!offers) {
			return;
		}
		var state = {
			cartTotal: Number(offers.cartTotal) || 0,
			categoryCounts: offers.categoryCounts || {},
			categorySubtotals: offers.categorySubtotals || {}
		};
		var best = pickBestNudge(state);
		injectNudge(best);
	}

	function refreshFromServer() {
		var offers = getOffers();
		if (!offers || !offers.ajaxUrl) {
			renderFromCurrentOffers();
			return;
		}

		var body = 'action=ruhratna_get_cart_counts&nonce=' + encodeURIComponent(offers.nonce || '');

		fetch(offers.ajaxUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
			body: body
		}).then(function (res) {
			if (!res.ok) { throw new Error('bad status'); }
			return res.json();
		}).then(function (data) {
			if (data) {
				offers.cartTotal = Number(data.cartTotal) || 0;
				offers.categoryCounts = data.counts || {};
				offers.categorySubtotals = data.categorySubtotals || {};
				offers.bundleCategorySlugs = data.bundleCategorySlugs || [];
			}
			renderFromCurrentOffers();
		}).catch(function () {
			renderFromCurrentOffers();
		});
	}

	function bind() {
		if (!window.jQuery) return;
		var $ = window.jQuery;
		$(document.body).on('xoo_wsc_cart_opened', function () {
			renderFromCurrentOffers();
		});
		$(document.body).on('xoo_wsc_cart_updated', function () {
			refreshFromServer();
		});
		if (document.querySelector(ANCHOR_SELECTOR)) {
			renderFromCurrentOffers();
		}
	}

	window.addEventListener('load', bind, { once: true });
})();
