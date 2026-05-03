<?php
/**
 * Plugin Name: Ruhratna Cart Nudge
 * Plugin URI:  https://ruhratna.com/
 * Description: Shows a single best-offer nudge above the checkout button inside the XOO side cart. Works with Shiprocket-applied discounts (never modifies cart totals).
 * Version:     1.7.0
 * Author:      Ruhratna
 * License:     GPL-2.0-or-later
 * Text Domain: ruhratna-cart-nudge
 * Requires at least: 5.8
 * Requires PHP: 7.2
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'RUHRATNA_NUDGE_PLUGIN_FILE' ) ) {
	define( 'RUHRATNA_NUDGE_PLUGIN_FILE', __FILE__ );
}

final class Ruhratna_Cart_Nudge {

	const VERSION = '1.7.0';

	/**
	 * Slab discounts — cart subtotal threshold => percent off.
	 * Stored in the `ruhratna_nudge_slabs` option; the array below is the default
	 * fallback used when the option doesn't exist yet.
	 */
	private static function get_slabs() {
		$defaults = array(
			array( 'min' => 2000, 'percent' => 10 ),
			array( 'min' => 3000, 'percent' => 15 ),
			array( 'min' => 5000, 'percent' => 20 ),
		);
		return get_option( 'ruhratna_nudge_slabs', $defaults );
	}

	/**
	 * Bundle offers — category slug based.
	 * Stored in the `ruhratna_nudge_bundles` option; the array below is the default
	 * fallback used when the option doesn't exist yet. Each bundle carries an
	 * ordered `steps` array (one entry per quantity from 1 to bundle.qty); the
	 * final entry represents the unlocked state.
	 */
	private static function get_bundles() {
		$defaults = array(
			array(
				'category' => 'hotpicks',
				'label'    => 'Hot Pick',
				'qty'      => 5,
				'price'    => 1999,
				'steps'    => array(
					array(
						'primary'   => 'Add 4 more Hotpicks to unlock ₹1,999 deal',
						'secondary' => 'Get any 5 Hotpicks for Flat ₹1,999',
					),
					array(
						'primary'   => 'Almost there - add 3 more Hotpicks!',
						'secondary' => 'Get any 5 Hotpicks for Flat ₹1,999',
					),
					array(
						'primary'   => 'Almost there - add 2 more Hotpicks!',
						'secondary' => 'Get any 5 Hotpicks for Flat ₹1,999',
					),
					array(
						'primary'   => 'Almost there - add 1 more Hotpick!',
						'secondary' => 'Get any 5 Hotpicks for Flat ₹1,999',
					),
					array(
						'primary'   => 'Your Hotpick bundle is unlocked!',
						'secondary' => '5 Hotpicks for Flat ₹1,999 - discount will be applied at checkout',
					),
				),
			),
		);
		return get_option( 'ruhratna_nudge_bundles', $defaults );
	}

	public static function init() {
		add_action( 'wp_footer', array( __CLASS__, 'render_footer' ), 99 );
		add_action( 'wp_ajax_ruhratna_get_cart_counts', array( __CLASS__, 'ajax_get_cart_counts' ) );
		add_action( 'wp_ajax_nopriv_ruhratna_get_cart_counts', array( __CLASS__, 'ajax_get_cart_counts' ) );
	}

	/**
	 * Build a snapshot of cart state needed by the JS.
	 *
	 * @return array{cartTotal:float, categoryCounts:array<string,int>}
	 */
	private static function get_cart_snapshot() {
		$snapshot = array(
			'cartTotal'           => 0.0,
			'categoryCounts'      => array(),
			'categorySubtotals'   => array(),
			'bundleCategorySlugs' => array(),
		);

		if ( ! function_exists( 'WC' ) || ! WC() || ! WC()->cart ) {
			return $snapshot;
		}

		$cart = WC()->cart;

		$snapshot['cartTotal'] = (float) $cart->get_subtotal() + (float) $cart->get_subtotal_tax();

		$counts    = array();
		$subtotals = array();
		foreach ( $cart->get_cart() as $cart_item ) {
			$product_id = ! empty( $cart_item['product_id'] ) ? (int) $cart_item['product_id'] : 0;
			$qty        = ! empty( $cart_item['quantity'] ) ? (int) $cart_item['quantity'] : 0;
			if ( ! $product_id || ! $qty ) {
				continue;
			}

			$line_total = isset( $cart_item['line_total'] ) ? (float) $cart_item['line_total'] : 0.0;

			$terms = get_the_terms( $product_id, 'product_cat' );
			if ( empty( $terms ) || is_wp_error( $terms ) ) {
				continue;
			}

			foreach ( $terms as $term ) {
				if ( empty( $term->slug ) ) {
					continue;
				}
				if ( ! isset( $counts[ $term->slug ] ) ) {
					$counts[ $term->slug ] = 0;
				}
				$counts[ $term->slug ] += $qty;

				if ( ! isset( $subtotals[ $term->slug ] ) ) {
					$subtotals[ $term->slug ] = 0.0;
				}
				$subtotals[ $term->slug ] += $line_total;
			}
		}

		$snapshot['categoryCounts']    = $counts;
		$snapshot['categorySubtotals'] = $subtotals;

		$bundle_slugs = array();
		foreach ( self::get_bundles() as $bundle ) {
			if ( ! empty( $bundle['category'] ) ) {
				$bundle_slugs[] = $bundle['category'];
			}
		}
		$snapshot['bundleCategorySlugs'] = $bundle_slugs;

		return $snapshot;
	}

	public static function render_footer() {
		if ( is_admin() ) {
			return;
		}
		if ( ! function_exists( 'WC' ) ) {
			return;
		}

		$snapshot = self::get_cart_snapshot();

		$currency = function_exists( 'get_woocommerce_currency_symbol' ) ? get_woocommerce_currency_symbol() : '₹';

		$payload = array(
			'cartTotal'           => $snapshot['cartTotal'],
			'categoryCounts'      => (object) $snapshot['categoryCounts'],
			'categorySubtotals'   => (object) $snapshot['categorySubtotals'],
			'bundleCategorySlugs' => $snapshot['bundleCategorySlugs'],
			'slabs'               => self::get_slabs(),
			'bundles'             => self::get_bundles(),
			'currency'            => '₹',
			'reassuranceText'     => get_option( 'ruhratna_nudge_reassurance_text', 'Shipping & discounts applied at checkout' ),
			'ajaxUrl'             => admin_url( 'admin-ajax.php' ),
			'nonce'               => wp_create_nonce( 'ruhratna_cart_nudge' ),
		);

		$plugin_url = plugin_dir_url( __FILE__ );

		echo '<script id="ruhratna-cart-nudge-data">window.RuhratnaOffers = ' . wp_json_encode( $payload ) . ';</script>' . "\n";

		$css_file = plugin_dir_path( __FILE__ ) . 'assets/cart-nudge.css';
		if ( file_exists( $css_file ) ) {
			echo '<style id="ruhratna-cart-nudge-css">' . file_get_contents( $css_file ) . '</style>';
		}

		// Read the JS file and output inline - bypasses FlyingPress completely
		$js_file = plugin_dir_path( __FILE__ ) . 'assets/cart-nudge.js';
		if ( file_exists( $js_file ) ) {
			echo '<script id="ruhratna-cart-nudge">' . file_get_contents( $js_file ) . '</script>';
		}
	}

	public static function ajax_get_cart_counts() {
		check_ajax_referer( 'ruhratna_cart_nudge', 'nonce', false );

		if ( function_exists( 'WC' ) && WC() && WC()->cart ) {
			WC()->cart->get_cart();
		}

		$snapshot = self::get_cart_snapshot();

		wp_send_json(
			array(
				'counts'              => (object) $snapshot['categoryCounts'],
				'categorySubtotals'   => (object) $snapshot['categorySubtotals'],
				'bundleCategorySlugs' => $snapshot['bundleCategorySlugs'],
				'cartTotal'           => $snapshot['cartTotal'],
			)
		);
	}
}

Ruhratna_Cart_Nudge::init();

// Admin UI loads only in wp-admin. Nothing here runs on the frontend.
if ( is_admin() ) {
	require_once plugin_dir_path( __FILE__ ) . 'includes/class-ruhratna-cart-nudge-admin.php';
	Ruhratna_Cart_Nudge_Admin::init();
}
