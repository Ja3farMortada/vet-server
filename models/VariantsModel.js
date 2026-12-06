const pool = require("../config/database");
const StockGuard = require("./StockGuard");
const { StockRuleError } = StockGuard;

class Variant {
	/** Rejects a second live expiry date with the same day on one product. */
	static async #assertUniqueDate(product_id, expiry_date, except_id = null) {
		const [[duplicate]] = await pool.query(
			`SELECT variant_id FROM products_variants
			 WHERE product_id_fk = ? AND expiry_date = ? AND is_deleted = 0
			 AND variant_id <> ?`,
			[product_id, expiry_date, except_id ?? 0]
		);
		if (duplicate) {
			throw new StockRuleError(`Expiry date ${expiry_date} already exists for this product.`);
		}
	}

	// create variant
	static async create(data) {
		const [[product]] = await pool.query(
			`SELECT has_variants FROM products WHERE product_id = ? AND is_deleted = 0`,
			[data.product_id_fk]
		);
		if (!product) throw new StockRuleError("Product not found.");
		if (product.has_variants != 1) {
			throw new StockRuleError("Enable expiry dates on this product first.");
		}
		await this.#assertUniqueDate(data.product_id_fk, data.expiry_date);

		await pool.query(`INSERT INTO products_variants SET ?`, {
			product_id_fk: data.product_id_fk,
			expiry_date: data.expiry_date,
		});
	}

	/**
	 * Only the date can change. A date never moves to another product: its
	 * stock rows belong to this one, so moving it would split the product's
	 * quantity from the sum of its dates.
	 * @returns the id of the product the date belongs to
	 */
	static async update(variant) {
		const [[existing]] = await pool.query(
			`SELECT product_id_fk FROM products_variants WHERE variant_id = ?`,
			[variant.variant_id]
		);
		if (!existing) throw new StockRuleError("Expiry date not found.");
		await this.#assertUniqueDate(existing.product_id_fk, variant.expiry_date, variant.variant_id);

		await pool.query(`UPDATE products_variants SET expiry_date = ? WHERE variant_id = ?`, [
			variant.expiry_date,
			variant.variant_id,
		]);
		return existing.product_id_fk;
	}

	/**
	 * Only an empty date can go: deleting one that still holds stock (positive
	 * or negative) would hide that stock from the dates while it still counts
	 * in the product total.
	 */
	static async delete(id) {
		const [[existing]] = await pool.query(
			`SELECT product_id_fk, expiry_date FROM products_variants WHERE variant_id = ?`,
			[id]
		);
		if (!existing) throw new StockRuleError("Expiry date not found.");

		const quantity = await StockGuard.variantQuantity(pool, id);
		if (quantity !== 0) {
			throw new StockRuleError(
				`Expiry date ${existing.expiry_date} still has ${quantity} in stock: correct it to 0 before deleting it.`
			);
		}

		await pool.query(`UPDATE products_variants SET is_deleted = 1 WHERE variant_id = ?`, [id]);
		return existing;
	}
}

module.exports = Variant;
