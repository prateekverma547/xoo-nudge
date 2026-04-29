(function () {
	'use strict';

	var NUDGE_ID = 'rn-cart-nudge';
	var BTN_CTN_SELECTOR = '.xoo-wsc-ft-buttons-cont';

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
				message: 'You\'re ' + formatINR(diff) + ' away from ' + first.percent + '% off your entire order! 🎉'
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
				message: '🎉 ' + current.percent + '% off unlocked! Add ' + formatINR(diffNext) + ' more to get ' + next.percent + '% off your entire order'
			};
		}

		// At max slab — saving is current slab on current cart.
		var maxSaving = cartTotal * (current.percent / 100);
		return {
			saving: maxSaving,
			unlocked: true,
			maxed: true,
			message: '🎉 Best deal unlocked — ' + current.percent + '% off applies to your entire order at checkout'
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
		var label = bundle.label || 'bundle';

		if (have >= qty) {
			return {
				saving: saving,
				unlocked: true,
				message: '🎉 Deal unlocked! Any ' + qty + ' pieces @ ' + formatINR(price) + ' will be applied at checkout'
			};
		}

		var need = qty - have;
		return {
			saving: saving,
			unlocked: false,
			message: 'Almost there! Add ' + need + ' more piece' + (need === 1 ? '' : 's') + ' to unlock any ' + qty + ' @ ' + formatINR(price) + ' 🛍️'
		};
	}

	function pickBestNudge(state) {
		var offers = getOffers();
		if (!offers) {
			return null;
		}
		var candidates = [];

		var slabResult = evaluateSlabs(state.cartTotal, offers.slabs || []);
		if (slabResult) {
			candidates.push(slabResult);
		}

		var bundles = Array.isArray(offers.bundles) ? offers.bundles : [];
		for (var i = 0; i < bundles.length; i++) {
			var br = evaluateBundle(bundles[i], state.categoryCounts, state);
			if (br) {
				candidates.push(br);
			}
		}

		if (candidates.length === 0) {
			return null;
		}

		candidates.sort(function (a, b) { return b.saving - a.saving; });
		return candidates[0];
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

		var anchor = document.querySelector(BTN_CTN_SELECTOR);
		if (!anchor) {
			return;
		}

		var el = document.createElement('div');
		el.id = NUDGE_ID;
		el.className = 'rn-nudge ' + (nudge.unlocked ? 'rn-nudge--unlocked' : 'rn-nudge--progress');

		var inner = document.createElement('span');
		if (nudge.unlocked) {
			inner.className = 'rn-unlocked-badge';
		}
		inner.textContent = nudge.message;
		el.appendChild(inner);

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
		if (document.querySelector('.xoo-wsc-ft-buttons-cont')) {
			renderFromCurrentOffers();
		}
	}

	window.addEventListener('load', bind, { once: true });
})();
