(function ($) {
	'use strict';

	function nextIndex($container, rowSelector) {
		var max = -1;
		$container.find(rowSelector).each(function () {
			var v = parseInt($(this).attr('data-index'), 10);
			if (!isNaN(v) && v > max) {
				max = v;
			}
		});
		return max + 1;
	}

	function relabelStepsForBundle($bundleRow) {
		var unlocked = $bundleRow.find('.rn-steps-tbody > tr');
		var total = unlocked.length;
		unlocked.each(function (i) {
			var label = (i === total - 1) ? 'Unlocked state' : '';
			$(this).find('.rn-step-label').text(label);
		});
	}

	function renumberBundles() {
		$('.rn-bundles-container .rn-bundle-row').each(function (i) {
			$(this).find('.rn-bundle-num').text(i + 1);
		});
	}

	function buildStepHtml(bundleIndex, stepIndex) {
		var tpl = $('#rn-step-template').html() || '';
		return tpl
			.replace(/__BUNDLE_INDEX__/g, bundleIndex)
			.replace(/__STEP_INDEX__/g, stepIndex);
	}

	function syncStepsToQty($bundleRow) {
		var qty = Math.max(1, parseInt($bundleRow.find('.rn-bundle-qty').val(), 10) || 1);
		var bundleIndex = $bundleRow.attr('data-index');
		var $tbody = $bundleRow.find('.rn-steps-tbody');
		var current = $tbody.children('tr').length;

		if (qty > current) {
			for (var i = current; i < qty; i++) {
				$tbody.append(buildStepHtml(bundleIndex, i));
			}
		} else if (qty < current) {
			$tbody.children('tr').slice(qty).remove();
		}

		relabelStepsForBundle($bundleRow);
	}

	$(document).on('change input', '.rn-bundle-qty', function () {
		syncStepsToQty($(this).closest('.rn-bundle-row'));
	});

	$(document).on('click', '.rn-add-bundle', function (e) {
		e.preventDefault();
		var $container = $('.rn-bundles-container');
		var idx = nextIndex($container, '.rn-bundle-row');
		var tpl = $('#rn-bundle-template').html() || '';
		var html = tpl.replace(/__BUNDLE_INDEX__/g, idx);
		$container.append(html);
		renumberBundles();
	});

	$(document).on('click', '.rn-delete-bundle', function (e) {
		e.preventDefault();
		if (!window.confirm('Delete this bundle? This is not saved until you click "Save bundles".')) {
			return;
		}
		$(this).closest('.rn-bundle-row').remove();
		renumberBundles();
	});

	// Slabs
	$(document).on('click', '.rn-add-slab', function (e) {
		e.preventDefault();
		var $tbody = $('.rn-slabs-tbody');
		var idx = nextIndex($tbody, '.rn-slab-row');
		var tpl = $('#rn-slab-template').html() || '';
		var html = tpl.replace(/__SLAB_INDEX__/g, idx);
		$tbody.append(html);
	});

	$(document).on('click', '.rn-delete-slab', function (e) {
		e.preventDefault();
		if (!window.confirm('Delete this slab? This is not saved until you click "Save slabs".')) {
			return;
		}
		$(this).closest('.rn-slab-row').remove();
	});

	$(function () {
		renumberBundles();
		$('.rn-bundle-row').each(function () {
			relabelStepsForBundle($(this));
		});
	});
})(jQuery);
