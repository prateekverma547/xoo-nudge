<?php
/**
 * Admin UI for Ruhratna Cart Nudge.
 *
 * Loaded only when is_admin() is true (see main plugin file). Nothing in this
 * file should ever fire on the frontend.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Ruhratna_Cart_Nudge_Admin {

	const PARENT_SLUG     = 'ruhratna-nudge';
	const SLABS_SLUG      = 'ruhratna-nudge-slabs';
	const SETTINGS_SLUG   = 'ruhratna-nudge-settings';
	const BUNDLES_OPT     = 'ruhratna_nudge_bundles';
	const SLABS_OPT       = 'ruhratna_nudge_slabs';
	const REASSURANCE_OPT = 'ruhratna_nudge_reassurance_text';
	const CAPABILITY      = 'manage_options';

	const REASSURANCE_DEFAULT = 'Shipping & discounts applied at checkout';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'register_menu' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_assets' ) );
	}

	/* -------------------------------------------------------------------------
	 *  Defaults
	 *
	 *  These mirror the defaults inside Ruhratna_Cart_Nudge::get_slabs() and
	 *  ::get_bundles() in the main plugin file. We duplicate them here so that
	 *  a first-time admin visit (option not yet saved) shows the same config
	 *  the frontend currently uses — that way clicking "Save" without edits
	 *  doesn't accidentally blank out the live offer.
	 *
	 *  KEEP IN SYNC WITH ruhratna-cart-nudge.php → get_slabs() / get_bundles().
	 * ---------------------------------------------------------------------- */

	private static function default_bundles() {
		return array(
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
	}

	private static function default_slabs() {
		return array(
			array( 'min' => 2000, 'percent' => 10 ),
			array( 'min' => 3000, 'percent' => 15 ),
			array( 'min' => 5000, 'percent' => 20 ),
		);
	}

	/* -------------------------------------------------------------------------
	 *  Menu registration
	 * ---------------------------------------------------------------------- */

	public static function register_menu() {
		add_menu_page(
			__( 'XOO Nudge', 'ruhratna-cart-nudge' ),
			__( 'XOO Nudge', 'ruhratna-cart-nudge' ),
			self::CAPABILITY,
			self::PARENT_SLUG,
			array( __CLASS__, 'render_bundles_page' ),
			'dashicons-tag'
		);

		// Same slug as parent → renames the auto-generated first child to "Bundles".
		add_submenu_page(
			self::PARENT_SLUG,
			__( 'Bundles', 'ruhratna-cart-nudge' ),
			__( 'Bundles', 'ruhratna-cart-nudge' ),
			self::CAPABILITY,
			self::PARENT_SLUG,
			array( __CLASS__, 'render_bundles_page' )
		);

		add_submenu_page(
			self::PARENT_SLUG,
			__( 'Slabs', 'ruhratna-cart-nudge' ),
			__( 'Slabs', 'ruhratna-cart-nudge' ),
			self::CAPABILITY,
			self::SLABS_SLUG,
			array( __CLASS__, 'render_slabs_page' )
		);

		add_submenu_page(
			self::PARENT_SLUG,
			__( 'General Settings', 'ruhratna-cart-nudge' ),
			__( 'General Settings', 'ruhratna-cart-nudge' ),
			self::CAPABILITY,
			self::SETTINGS_SLUG,
			array( __CLASS__, 'render_settings_page' )
		);
	}

	/* -------------------------------------------------------------------------
	 *  Asset enqueue (only on our pages)
	 * ---------------------------------------------------------------------- */

	public static function enqueue_assets() {
		$page = isset( $_GET['page'] ) ? sanitize_text_field( wp_unslash( $_GET['page'] ) ) : '';
		if ( ! in_array( $page, array( self::PARENT_SLUG, self::SLABS_SLUG, self::SETTINGS_SLUG ), true ) ) {
			return;
		}

		$plugin_url = defined( 'RUHRATNA_NUDGE_PLUGIN_FILE' )
			? plugin_dir_url( RUHRATNA_NUDGE_PLUGIN_FILE )
			: plugin_dir_url( dirname( __FILE__ ) );
		$version    = defined( 'Ruhratna_Cart_Nudge::VERSION' ) ? Ruhratna_Cart_Nudge::VERSION : '1.0.0';

		wp_enqueue_style(
			'ruhratna-nudge-admin',
			$plugin_url . 'assets/admin.css',
			array(),
			$version
		);

		wp_enqueue_script(
			'ruhratna-nudge-admin',
			$plugin_url . 'assets/admin.js',
			array( 'jquery' ),
			$version,
			true
		);
	}

	/* -------------------------------------------------------------------------
	 *  Bundles page
	 * ---------------------------------------------------------------------- */

	public static function render_bundles_page() {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to view this page.', 'ruhratna-cart-nudge' ) );
		}

		self::maybe_save_bundles();

		$bundles = get_option( self::BUNDLES_OPT, null );
		if ( ! is_array( $bundles ) ) {
			$bundles = self::default_bundles();
		}
		?>
		<div class="wrap rn-admin">
			<h1><?php esc_html_e( 'XOO Nudge — Bundles', 'ruhratna-cart-nudge' ); ?></h1>
			<p class="description">
				<?php esc_html_e( 'Configure category-based bundle offers. Each bundle has one step row per quantity (e.g. qty=5 → 5 rows). The last row is the unlocked state shown when the customer hits the bundle quantity.', 'ruhratna-cart-nudge' ); ?>
			</p>
			<p class="description">
				<strong><?php esc_html_e( 'Reminder:', 'ruhratna-cart-nudge' ); ?></strong>
				<?php esc_html_e( 'These values must match the discount config in Shiprocket Checkout exactly — mismatches show wrong totals to the customer.', 'ruhratna-cart-nudge' ); ?>
			</p>

			<?php settings_errors( 'ruhratna_nudge' ); ?>

			<form method="post" action="">
				<?php wp_nonce_field( 'ruhratna_save_bundles', 'ruhratna_save_bundles_nonce' ); ?>

				<div class="rn-bundles-container">
					<?php foreach ( $bundles as $i => $bundle ) : ?>
						<?php echo self::bundle_row_html( (int) $i, $bundle ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped — escaped inside helper. ?>
					<?php endforeach; ?>
				</div>

				<p>
					<button type="button" class="button rn-add-bundle">
						<?php esc_html_e( '+ Add bundle', 'ruhratna-cart-nudge' ); ?>
					</button>
				</p>

				<p class="submit">
					<button type="submit" class="button button-primary">
						<?php esc_html_e( 'Save bundles', 'ruhratna-cart-nudge' ); ?>
					</button>
				</p>
			</form>

			<script type="text/html" id="rn-bundle-template">
				<?php echo self::bundle_row_html( '__BUNDLE_INDEX__', null ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</script>

			<script type="text/html" id="rn-step-template">
				<?php echo self::step_row_html( '__BUNDLE_INDEX__', '__STEP_INDEX__', '', '', false ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</script>
		</div>
		<?php
	}

	private static function bundle_row_html( $index, $bundle ) {
		$is_template = ( '__BUNDLE_INDEX__' === $index );

		$category = ( $bundle && isset( $bundle['category'] ) ) ? $bundle['category'] : '';
		$label    = ( $bundle && isset( $bundle['label'] ) ) ? $bundle['label'] : '';
		$qty      = ( $bundle && isset( $bundle['qty'] ) ) ? max( 1, (int) $bundle['qty'] ) : 1;
		$price    = ( $bundle && isset( $bundle['price'] ) ) ? $bundle['price'] : '';
		$steps    = ( $bundle && isset( $bundle['steps'] ) && is_array( $bundle['steps'] ) ) ? array_values( $bundle['steps'] ) : array();

		// For a brand-new template bundle, show one starter "Unlocked state" row.
		if ( $is_template ) {
			$steps = array( array( 'primary' => '', 'secondary' => '' ) );
			$qty   = 1;
		}

		// If existing bundle has fewer step rows than qty, pad with empties.
		while ( count( $steps ) < $qty ) {
			$steps[] = array( 'primary' => '', 'secondary' => '' );
		}
		// If more step rows than qty, trim.
		if ( count( $steps ) > $qty ) {
			$steps = array_slice( $steps, 0, $qty );
		}

		$idx_attr = is_string( $index ) ? $index : (string) $index;

		ob_start();
		?>
		<div class="rn-bundle-row" data-index="<?php echo esc_attr( $idx_attr ); ?>">
			<div class="rn-bundle-header">
				<h2 class="rn-bundle-title">
					<?php esc_html_e( 'Bundle', 'ruhratna-cart-nudge' ); ?>
					<span class="rn-bundle-num"></span>
				</h2>
				<button type="button" class="button-link-delete rn-delete-bundle">
					<?php esc_html_e( 'Delete bundle', 'ruhratna-cart-nudge' ); ?>
				</button>
			</div>

			<table class="form-table rn-bundle-fields">
				<tbody>
					<tr>
						<th scope="row">
							<label><?php esc_html_e( 'Category slug', 'ruhratna-cart-nudge' ); ?></label>
						</th>
						<td>
							<input type="text" class="regular-text" name="bundles[<?php echo esc_attr( $idx_attr ); ?>][category]" value="<?php echo esc_attr( $category ); ?>" placeholder="hotpicks">
							<p class="description"><?php esc_html_e( 'WooCommerce product_cat slug, e.g. "hotpicks".', 'ruhratna-cart-nudge' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row">
							<label><?php esc_html_e( 'Display label', 'ruhratna-cart-nudge' ); ?></label>
						</th>
						<td>
							<input type="text" class="regular-text" name="bundles[<?php echo esc_attr( $idx_attr ); ?>][label]" value="<?php echo esc_attr( $label ); ?>" placeholder="Hot Pick">
						</td>
					</tr>
					<tr>
						<th scope="row">
							<label><?php esc_html_e( 'Bundle quantity', 'ruhratna-cart-nudge' ); ?></label>
						</th>
						<td>
							<input type="number" min="1" max="50" step="1" class="small-text rn-bundle-qty" name="bundles[<?php echo esc_attr( $idx_attr ); ?>][qty]" value="<?php echo esc_attr( $qty ); ?>">
							<p class="description"><?php esc_html_e( 'Number of items required to unlock the bundle. Step rows update automatically when this changes.', 'ruhratna-cart-nudge' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row">
							<label><?php esc_html_e( 'Flat price (₹)', 'ruhratna-cart-nudge' ); ?></label>
						</th>
						<td>
							<input type="number" min="0" step="1" class="small-text" name="bundles[<?php echo esc_attr( $idx_attr ); ?>][price]" value="<?php echo esc_attr( $price ); ?>" placeholder="1999">
						</td>
					</tr>
				</tbody>
			</table>

			<h3 class="rn-steps-heading"><?php esc_html_e( 'Step messages', 'ruhratna-cart-nudge' ); ?></h3>
			<table class="widefat striped rn-steps-table">
				<thead>
					<tr>
						<th class="rn-step-col-label" style="width: 130px;"><?php esc_html_e( 'Step', 'ruhratna-cart-nudge' ); ?></th>
						<th><?php esc_html_e( 'Primary message', 'ruhratna-cart-nudge' ); ?></th>
						<th><?php esc_html_e( 'Secondary message', 'ruhratna-cart-nudge' ); ?></th>
					</tr>
				</thead>
				<tbody class="rn-steps-tbody">
					<?php foreach ( $steps as $j => $step ) : ?>
						<?php
						$is_last = ( $j === count( $steps ) - 1 );
						echo self::step_row_html( $idx_attr, (string) $j, $step['primary'], $step['secondary'], $is_last ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						?>
					<?php endforeach; ?>
				</tbody>
			</table>
		</div>
		<?php
		return ob_get_clean();
	}

	private static function step_row_html( $bundle_index, $step_index, $primary, $secondary, $is_last ) {
		$name_p = sprintf( 'bundles[%s][steps][%s][primary]', $bundle_index, $step_index );
		$name_s = sprintf( 'bundles[%s][steps][%s][secondary]', $bundle_index, $step_index );
		$label  = $is_last ? __( 'Unlocked state', 'ruhratna-cart-nudge' ) : '';

		ob_start();
		?>
		<tr>
			<td class="rn-step-label"><?php echo esc_html( $label ); ?></td>
			<td><input type="text" class="large-text" name="<?php echo esc_attr( $name_p ); ?>" value="<?php echo esc_attr( $primary ); ?>"></td>
			<td><input type="text" class="large-text" name="<?php echo esc_attr( $name_s ); ?>" value="<?php echo esc_attr( $secondary ); ?>"></td>
		</tr>
		<?php
		return ob_get_clean();
	}

	private static function maybe_save_bundles() {
		if ( empty( $_POST['ruhratna_save_bundles_nonce'] ) ) {
			return;
		}

		$nonce = sanitize_text_field( wp_unslash( $_POST['ruhratna_save_bundles_nonce'] ) );
		if ( ! wp_verify_nonce( $nonce, 'ruhratna_save_bundles' ) ) {
			wp_die( esc_html__( 'Security check failed.', 'ruhratna-cart-nudge' ) );
		}
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to save these settings.', 'ruhratna-cart-nudge' ) );
		}

		$raw_bundles = isset( $_POST['bundles'] ) && is_array( $_POST['bundles'] ) ? wp_unslash( $_POST['bundles'] ) : array();

		$clean = array();
		foreach ( $raw_bundles as $raw ) {
			if ( ! is_array( $raw ) ) {
				continue;
			}

			$category = isset( $raw['category'] ) ? sanitize_title( $raw['category'] ) : '';
			$label    = isset( $raw['label'] ) ? sanitize_text_field( $raw['label'] ) : '';
			$qty      = isset( $raw['qty'] ) ? max( 1, (int) $raw['qty'] ) : 1;
			$price    = isset( $raw['price'] ) ? max( 0, (float) $raw['price'] ) : 0;

			// Drop bundles that are essentially blank.
			if ( '' === $category && '' === $label ) {
				continue;
			}

			$raw_steps = isset( $raw['steps'] ) && is_array( $raw['steps'] ) ? array_values( $raw['steps'] ) : array();
			$steps     = array();
			for ( $j = 0; $j < $qty; $j++ ) {
				$primary   = isset( $raw_steps[ $j ]['primary'] ) ? sanitize_text_field( $raw_steps[ $j ]['primary'] ) : '';
				$secondary = isset( $raw_steps[ $j ]['secondary'] ) ? sanitize_text_field( $raw_steps[ $j ]['secondary'] ) : '';
				$steps[]   = array(
					'primary'   => $primary,
					'secondary' => $secondary,
				);
			}

			$clean[] = array(
				'category' => $category,
				'label'    => $label,
				'qty'      => $qty,
				'price'    => $price,
				'steps'    => $steps,
			);
		}

		update_option( self::BUNDLES_OPT, array_values( $clean ) );

		add_settings_error(
			'ruhratna_nudge',
			'bundles_saved',
			__( 'Bundles saved.', 'ruhratna-cart-nudge' ),
			'updated'
		);
	}

	/* -------------------------------------------------------------------------
	 *  Slabs page
	 * ---------------------------------------------------------------------- */

	public static function render_slabs_page() {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to view this page.', 'ruhratna-cart-nudge' ) );
		}

		self::maybe_save_slabs();

		$slabs = get_option( self::SLABS_OPT, null );
		if ( ! is_array( $slabs ) ) {
			$slabs = self::default_slabs();
		}
		?>
		<div class="wrap rn-admin">
			<h1><?php esc_html_e( 'XOO Nudge — Slabs', 'ruhratna-cart-nudge' ); ?></h1>
			<p class="description">
				<?php esc_html_e( 'Configure cart-subtotal-based slab discounts. Each slab unlocks at the given minimum cart total and applies the given percentage off.', 'ruhratna-cart-nudge' ); ?>
			</p>
			<p class="description">
				<strong><?php esc_html_e( 'Reminder:', 'ruhratna-cart-nudge' ); ?></strong>
				<?php esc_html_e( 'These values must match Shiprocket Checkout discount rules exactly.', 'ruhratna-cart-nudge' ); ?>
			</p>

			<?php settings_errors( 'ruhratna_nudge' ); ?>

			<form method="post" action="">
				<?php wp_nonce_field( 'ruhratna_save_slabs', 'ruhratna_save_slabs_nonce' ); ?>

				<table class="widefat striped rn-slabs-table">
					<thead>
						<tr>
							<th style="width: 200px;"><?php esc_html_e( 'Min cart value (₹)', 'ruhratna-cart-nudge' ); ?></th>
							<th style="width: 200px;"><?php esc_html_e( 'Discount percent (%)', 'ruhratna-cart-nudge' ); ?></th>
							<th style="width: 120px;"><?php esc_html_e( 'Actions', 'ruhratna-cart-nudge' ); ?></th>
						</tr>
					</thead>
					<tbody class="rn-slabs-tbody">
						<?php foreach ( $slabs as $i => $slab ) : ?>
							<?php echo self::slab_row_html( (int) $i, $slab ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<?php endforeach; ?>
					</tbody>
				</table>

				<p>
					<button type="button" class="button rn-add-slab">
						<?php esc_html_e( '+ Add slab', 'ruhratna-cart-nudge' ); ?>
					</button>
				</p>

				<p class="submit">
					<button type="submit" class="button button-primary">
						<?php esc_html_e( 'Save slabs', 'ruhratna-cart-nudge' ); ?>
					</button>
				</p>
			</form>

			<script type="text/html" id="rn-slab-template">
				<?php echo self::slab_row_html( '__SLAB_INDEX__', null ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</script>
		</div>
		<?php
	}

	private static function slab_row_html( $index, $slab ) {
		$min     = ( $slab && isset( $slab['min'] ) ) ? $slab['min'] : '';
		$percent = ( $slab && isset( $slab['percent'] ) ) ? $slab['percent'] : '';
		$idx     = is_string( $index ) ? $index : (string) $index;

		ob_start();
		?>
		<tr class="rn-slab-row" data-index="<?php echo esc_attr( $idx ); ?>">
			<td>
				<input type="number" min="0" step="1" class="regular-text" name="slabs[<?php echo esc_attr( $idx ); ?>][min]" value="<?php echo esc_attr( $min ); ?>" placeholder="2000">
			</td>
			<td>
				<input type="number" min="0" max="100" step="1" class="regular-text" name="slabs[<?php echo esc_attr( $idx ); ?>][percent]" value="<?php echo esc_attr( $percent ); ?>" placeholder="10">
			</td>
			<td>
				<button type="button" class="button-link-delete rn-delete-slab">
					<?php esc_html_e( 'Delete', 'ruhratna-cart-nudge' ); ?>
				</button>
			</td>
		</tr>
		<?php
		return ob_get_clean();
	}

	private static function maybe_save_slabs() {
		if ( empty( $_POST['ruhratna_save_slabs_nonce'] ) ) {
			return;
		}

		$nonce = sanitize_text_field( wp_unslash( $_POST['ruhratna_save_slabs_nonce'] ) );
		if ( ! wp_verify_nonce( $nonce, 'ruhratna_save_slabs' ) ) {
			wp_die( esc_html__( 'Security check failed.', 'ruhratna-cart-nudge' ) );
		}
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to save these settings.', 'ruhratna-cart-nudge' ) );
		}

		$raw_slabs = isset( $_POST['slabs'] ) && is_array( $_POST['slabs'] ) ? wp_unslash( $_POST['slabs'] ) : array();

		$clean = array();
		foreach ( $raw_slabs as $raw ) {
			if ( ! is_array( $raw ) ) {
				continue;
			}
			$min     = isset( $raw['min'] ) ? max( 0, (float) $raw['min'] ) : 0;
			$percent = isset( $raw['percent'] ) ? max( 0, min( 100, (float) $raw['percent'] ) ) : 0;

			// Skip rows where both fields are empty/zero — treats them as "delete" signals.
			if ( $min <= 0 && $percent <= 0 ) {
				continue;
			}

			$clean[] = array(
				'min'     => $min,
				'percent' => $percent,
			);
		}

		// Sort ascending by min for sane ordering.
		usort(
			$clean,
			function ( $a, $b ) {
				if ( $a['min'] === $b['min'] ) {
					return 0;
				}
				return ( $a['min'] < $b['min'] ) ? -1 : 1;
			}
		);

		update_option( self::SLABS_OPT, array_values( $clean ) );

		add_settings_error(
			'ruhratna_nudge',
			'slabs_saved',
			__( 'Slabs saved.', 'ruhratna-cart-nudge' ),
			'updated'
		);
	}

	/* -------------------------------------------------------------------------
	 *  General Settings page
	 * ---------------------------------------------------------------------- */

	public static function render_settings_page() {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to view this page.', 'ruhratna-cart-nudge' ) );
		}

		self::maybe_save_settings();

		$reassurance = get_option( self::REASSURANCE_OPT, self::REASSURANCE_DEFAULT );
		?>
		<div class="wrap rn-admin">
			<h1><?php esc_html_e( 'XOO Nudge — General Settings', 'ruhratna-cart-nudge' ); ?></h1>
			<p class="description">
				<?php esc_html_e( 'Plugin-wide settings that affect how the side-cart nudge is presented.', 'ruhratna-cart-nudge' ); ?>
			</p>

			<?php settings_errors( 'ruhratna_nudge' ); ?>

			<form method="post" action="">
				<?php wp_nonce_field( 'ruhratna_save_settings', 'ruhratna_save_settings_nonce' ); ?>

				<table class="form-table" role="presentation">
					<tbody>
						<tr>
							<th scope="row">
								<label for="ruhratna_reassurance_text"><?php esc_html_e( 'Reassurance line', 'ruhratna-cart-nudge' ); ?></label>
							</th>
							<td>
								<input
									type="text"
									id="ruhratna_reassurance_text"
									name="ruhratna_reassurance_text"
									class="regular-text"
									value="<?php echo esc_attr( $reassurance ); ?>"
									placeholder="<?php echo esc_attr( self::REASSURANCE_DEFAULT ); ?>"
								>
								<p class="description">
									<?php esc_html_e( 'Small line shown directly above the checkout button inside the XOO side cart. Leave blank to use the default.', 'ruhratna-cart-nudge' ); ?>
								</p>
							</td>
						</tr>
					</tbody>
				</table>

				<p class="submit">
					<button type="submit" class="button button-primary">
						<?php esc_html_e( 'Save settings', 'ruhratna-cart-nudge' ); ?>
					</button>
				</p>
			</form>
		</div>
		<?php
	}

	private static function maybe_save_settings() {
		if ( empty( $_POST['ruhratna_save_settings_nonce'] ) ) {
			return;
		}

		$nonce = sanitize_text_field( wp_unslash( $_POST['ruhratna_save_settings_nonce'] ) );
		if ( ! wp_verify_nonce( $nonce, 'ruhratna_save_settings' ) ) {
			wp_die( esc_html__( 'Security check failed.', 'ruhratna-cart-nudge' ) );
		}
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You do not have permission to save these settings.', 'ruhratna-cart-nudge' ) );
		}

		$raw = isset( $_POST['ruhratna_reassurance_text'] ) ? wp_unslash( $_POST['ruhratna_reassurance_text'] ) : '';
		$clean = sanitize_text_field( $raw );

		// Empty input → fall back to the default text on subsequent renders.
		if ( '' === $clean ) {
			$clean = self::REASSURANCE_DEFAULT;
		}

		update_option( self::REASSURANCE_OPT, $clean );

		add_settings_error(
			'ruhratna_nudge',
			'settings_saved',
			__( 'Settings saved.', 'ruhratna-cart-nudge' ),
			'updated'
		);
	}
}
