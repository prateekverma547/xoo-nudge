(function () {
	'use strict';

	var NUDGE_ID = 'rn-cart-nudge';
	var ANCHOR_SELECTOR = '.xoo-wsc-ft-buttons-cont';
	var lastRenderedCartTotal = null;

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

			// Build subMessage from up to 2 upcoming slabs above the first.
			var upcoming = [];
			for (var k = 1; k < sorted.length && upcoming.length < 2; k++) {
				upcoming.push(formatINR(sorted[k].min) + ' to save ' + sorted[k].percent + '%');
			}
			var firstSubMessage = upcoming.length > 0 ? ('Shop for ' + upcoming.join(', ')) : null;

			return {
				saving: potentialSaving,
				unlocked: false,
				message: 'Add ' + formatINR(diff) + ' more to unlock Flat ' + first.percent + '% off',
				subMessage: firstSubMessage,
				totalSteps: 0,
				progressLabel: formatINR(diff) + ' to go',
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
				message: 'Flat ' + current.percent + '% off is Unlocked!',
				subMessage: 'Add ' + formatINR(diffNext) + ' more to upgrade to ' + next.percent + '% off',
				totalSteps: 0,
				progressLabel: current.percent + '% unlocked',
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
			message: 'Flat ' + current.percent + '% off is Unlocked!',
			subMessage: 'Discount applied automatically at checkout',
			totalSteps: 0,
			progressLabel: current.percent + '% unlocked — best deal',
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

		var unlocked = have >= qty;

		// Resolve message + subMessage from bundle.steps when configured;
		// otherwise fall back to the original hardcoded strings exactly.
		var stepIndex = unlocked ? (qty - 1) : (have - 1);
		var step = (bundle.steps && bundle.steps[stepIndex]) ? bundle.steps[stepIndex] : null;
		var message;
		var subMessage;

		if (step && typeof step.primary === 'string' && step.primary !== '') {
			message = step.primary;
			subMessage = (typeof step.secondary === 'string' && step.secondary !== '') ? step.secondary : null;
		} else if (unlocked) {
			message = '🎉 Any ' + qty + ' pieces @ ' + formatINR(price) + ' will be applied at checkout';
			subMessage = null;
		} else {
			var need = qty - have;
			message = 'Almost there! Add ' + need + ' more piece' + (need === 1 ? '' : 's') + ' to unlock any ' + qty + ' @ ' + formatINR(price) + ' 🛍️';
			subMessage = null;
		}

		return {
			saving: saving,
			unlocked: unlocked,
			message: message,
			subMessage: subMessage,
			totalSteps: qty,
			filledSteps: have,
			progressLabel: unlocked ? 'Bundle unlocked' : (have + ' of ' + qty + ' added'),
			progress: bundleProgress
		};
	}

	function pickBestNudge(state) {
		var offers = getOffers();
		if (!offers) return null;

		var cartTotal = state.cartTotal;
		var categoryCounts = state.categoryCounts || {};
		var categorySubtotals = state.categorySubtotals || {};
		var bundles = Array.isArray(offers.bundles) ? offers.bundles : [];
		var slabs = offers.slabs || [];

		// Rule 1 — Empty cart, show nothing.
		if (cartTotal <= 0) return null;

		// Walk every bundle. A bundle is a "candidate" once the cart has at
		// least 1 item from its category; "completable" once it has enough
		// items to unlock the deal.
		var bundleCandidates = [];
		var completableBundles = [];
		for (var i = 0; i < bundles.length; i++) {
			var bundle = bundles[i];
			if (!bundle || !bundle.category) continue;
			var haveQty = categoryCounts[bundle.category] || 0;
			if (haveQty < 1) continue;
			bundleCandidates.push(bundle);
			var bundleQty = Number(bundle.qty) || 0;
			if (bundleQty > 0 && haveQty >= bundleQty) {
				completableBundles.push(bundle);
			}
		}

		// No bundle candidates → slab only.
		if (bundleCandidates.length === 0) {
			return evaluateSlabs(cartTotal, slabs);
		}

		// Pick the bundle with the highest projected saving from evaluateBundle().
		var bestByEvaluatedSaving = function (list) {
			var bestNudge = null;
			var bestSaving = -Infinity;
			for (var j = 0; j < list.length; j++) {
				var nudge = evaluateBundle(list[j], categoryCounts, state);
				if (!nudge) continue;
				var s = Number(nudge.saving) || 0;
				if (s > bestSaving) {
					bestSaving = s;
					bestNudge = nudge;
				}
			}
			return bestNudge;
		};

		// Any completable bundle wins, regardless of mixed/pure cart.
		if (completableBundles.length > 0) {
			var bestCompletable = bestByEvaluatedSaving(completableBundles);
			if (bestCompletable) return bestCompletable;
			// Fall through if every evaluateBundle() returned null (shouldn't happen).
		}

		// Candidates exist but none completable. Generalised hasNonBundleItems:
		// cartSubtotal = max of categorySubtotals (see CLAUDE.md §3 on the
		// multi-category WC product issue); bundle spend = SUM of subtotals
		// across every bundle's category. Sum assumes bundle categories are
		// disjoint (one product belongs to at most one bundle category) —
		// holds for the current taxonomy. If two bundles ever target
		// overlapping categories this would over-count and incorrectly
		// suppress the slab in mixed carts.
		var cartSubtotal = 0;
		for (var k in categorySubtotals) {
			if (categorySubtotals[k] > cartSubtotal) {
				cartSubtotal = categorySubtotals[k];
			}
		}
		var bundleSubtotalsSum = 0;
		for (var b = 0; b < bundles.length; b++) {
			var bcat = bundles[b] && bundles[b].category;
			if (bcat && categorySubtotals[bcat]) {
				bundleSubtotalsSum += categorySubtotals[bcat];
			}
		}
		var hasNonBundleItems = (cartSubtotal - bundleSubtotalsSum) > 1;

		if (!hasNonBundleItems) {
			// Pure-bundle cart, no completable bundle yet → push the most
			// valuable in-progress bundle.
			var bestInProgress = bestByEvaluatedSaving(bundleCandidates);
			if (bestInProgress) return bestInProgress;
			return evaluateSlabs(cartTotal, slabs);
		}

		// Mixed cart with no completable bundle → slab.
		return evaluateSlabs(cartTotal, slabs);
	}

	function removeExisting() {
		var existing = document.getElementById(NUDGE_ID);
		if (existing && existing.parentNode) {
			existing.parentNode.removeChild(existing);
		}
		var reassurance = document.getElementById('rn-reassurance');
		if (reassurance && reassurance.parentNode) {
			reassurance.parentNode.removeChild(reassurance);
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

		// Dots row — only render when the nudge declares discrete steps
		// (totalSteps > 0). Slabs pass 0 to suppress dots; bundles pass qty.
		var totalSteps = Math.max(0, Math.floor(Number(nudge.totalSteps) || 0));
		if (totalSteps > 0) {
			var filledCount = Math.max(0, Math.min(totalSteps, Math.floor(Number(nudge.filledSteps) || 0)));
			var dotsRow = document.createElement('div');
			dotsRow.className = 'rn-dots-row';
			for (var d = 0; d < totalSteps; d++) {
				var dot = document.createElement('span');
				dot.className = 'rn-dot' + (d < filledCount ? ' rn-dot--filled' : '');
				dotsRow.appendChild(dot);
			}
			el.appendChild(dotsRow);
		}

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
		label.textContent = nudge.progressLabel || '';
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

		// Insert nudge first, then reassurance — both via beforebegin against
		// the same anchor so reassurance ends up between the nudge and the
		// checkout button.
		anchor.insertAdjacentElement('beforebegin', el);

		var reassurance = document.createElement('p');
		reassurance.id = 'rn-reassurance';
		var offers = getOffers();
		reassurance.textContent = (offers && typeof offers.reassuranceText === 'string' && offers.reassuranceText !== '')
			? offers.reassuranceText
			: 'Shipping & discounts applied at checkout';
		anchor.insertAdjacentElement('beforebegin', reassurance);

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
		if (lastRenderedCartTotal !== null && lastRenderedCartTotal === state.cartTotal) {
			return;
		}
		lastRenderedCartTotal = state.cartTotal;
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
		$(document.body).on('xoo_wsc_cart_updated', function () {
			refreshFromServer();
		});

		// Watch for cart drawer becoming visible
		var wasOpen = false;
		var observer = new MutationObserver(function (mutations) {
			var isOpen = document.body.classList.contains('xoo-wsc-cart-active');
			if (isOpen && !wasOpen) {
				wasOpen = true;
				refreshFromServer();
			}
			if (!isOpen) {
				wasOpen = false;
			}
		});
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
	}

	window.addEventListener('load', bind, { once: true });
})();
