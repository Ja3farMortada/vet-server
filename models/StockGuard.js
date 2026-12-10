/**
 * Stock rule for products with expiry dates (products.has_variants = 1):
 * every unit of stock lives on one of the product's live expiry dates, so the
 * product quantity always equals the sum of its dates.
 *
 * Every write to inventory_transactions goes through here:
 *   1. toMovements()  turns document lines into the stock rows they cause,
 *                     using the product as stored in the DB (not the client's
 *                     copy) to decide stock management and expiry tracking.
 *   2. guard()        rejects rows that would put stock of an expiry product
 *                     anywhere but on one of its dates.
 *
 * Edits and deletes pass the rows they are replacing as `previous`, so a line
 * the user did not touch is never rejected — old documents written before this
 * rule (lines with no date) stay editable as long as those lines are unchanged.
 */

/** A 4xx error whose message is safe to show the user (see errorHandler). */
class StockRuleError extends Error {
    constructor(message) {
        super(message);
        this.status = 400;
    }
}

const EPSILON = 1e-9;

const keyOf = (productId, variantId) => `${productId}|${variantId ?? ""}`;

/**
 * @param {object} connection  transaction connection
 * @param {Array<{product_id, variant_id?, quantity}>} items  document lines
 * @param {1|-1} sign  +1 adds stock (supply, return), -1 removes it (sale)
 * @returns {Promise<Array<{product_id, variant_id, quantity}>>} signed rows,
 *   only for stock-managed products; products without expiry dates never
 *   carry a date.
 */
async function toMovements(connection, items, sign) {
    const ids = [...new Set((items || []).map((i) => Number(i.product_id)))];
    if (!ids.length) return [];

    const [products] = await connection.query(
        `SELECT product_id, stock_management, has_variants
         FROM products WHERE product_id IN (?)`,
        [ids],
    );
    const byId = new Map(products.map((p) => [p.product_id, p]));

    return items.flatMap((item) => {
        const product = byId.get(Number(item.product_id));
        if (!product || product.stock_management != 1) return [];
        return [
            {
                product_id: product.product_id,
                variant_id:
                    product.has_variants == 1
                        ? Number(item.variant_id) || null
                        : null,
                quantity: sign * Number(item.quantity),
            },
        ];
    });
}

/** The rows a document currently holds in the ledger, for edits/deletes. */
async function currentMovements(connection, orderId, type) {
    const [rows] = await connection.query(
        `SELECT product_id_fk AS product_id, variant_id, quantity
         FROM inventory_transactions
         WHERE order_id_fk = ? AND transaction_type = ?`,
        [orderId, type],
    );
    return rows;
}

function sumByKey(rows) {
    const map = new Map();
    for (const row of rows) {
        const key = keyOf(row.product_id, row.variant_id);
        const entry = map.get(key) ?? {
            product_id: Number(row.product_id),
            variant_id: row.variant_id ?? null,
            quantity: 0,
        };
        entry.quantity += Number(row.quantity);
        map.set(key, entry);
    }
    return map;
}

/**
 * Throws StockRuleError when `movements` would put stock of an expiry product
 * on no date or on a date of another product. A date that was deleted but gets
 * stock again (e.g. an invoice on it is deleted) is restored, so its stock
 * stays visible instead of hiding on a deleted date.
 *
 * @param {Array} movements  the rows about to be written
 * @param {Array} previous   the rows being replaced (edit/delete), else []
 */
async function guard(connection, movements, previous = []) {
    const next = sumByKey(movements);
    const prev = sumByKey(previous);

    const changed = [];
    for (const key of new Set([...next.keys(), ...prev.keys()])) {
        const after = next.get(key)?.quantity ?? 0;
        const before = prev.get(key)?.quantity ?? 0;
        if (Math.abs(after - before) < EPSILON) continue;
        const { product_id, variant_id } = next.get(key) ?? prev.get(key);
        changed.push({ product_id, variant_id, after });
    }
    if (!changed.length) return;

    const [products] = await connection.query(
        `SELECT product_id, product_name FROM products
         WHERE product_id IN (?) AND has_variants = 1 AND stock_management = 1`,
        [[...new Set(changed.map((c) => c.product_id))]],
    );
    const tracked = new Map(products.map((p) => [p.product_id, p]));
    if (!tracked.size) return;

    const variantIds = changed
        .filter((c) => tracked.has(c.product_id) && c.variant_id != null)
        .map((c) => c.variant_id);
    const [variants] = variantIds.length
        ? await connection.query(
              `SELECT variant_id, product_id_fk, expiry_date, is_deleted
               FROM products_variants WHERE variant_id IN (?)`,
              [variantIds],
          )
        : [[]];
    const variantById = new Map(variants.map((v) => [v.variant_id, v]));

    const toRestore = [];
    for (const c of changed) {
        const product = tracked.get(c.product_id);
        if (!product) continue;

        // Stock leaving a line (after = 0) is always allowed: it only undoes
        // what that line did. Anything that adds or keeps stock needs a date.
        if (c.variant_id == null) {
            if (Math.abs(c.after) < EPSILON) continue;
            throw new StockRuleError(
                `"${product.product_name}" has expiry dates: choose the expiry date for this item.`,
            );
        }

        const variant = variantById.get(c.variant_id);
        if (!variant || variant.product_id_fk !== c.product_id) {
            if (Math.abs(c.after) < EPSILON) continue;
            throw new StockRuleError(
                `The expiry date chosen for "${product.product_name}" does not belong to it.`,
            );
        }
        if (variant.is_deleted) toRestore.push(variant.variant_id);
    }

    if (toRestore.length) {
        await connection.query(
            `UPDATE products_variants SET is_deleted = 0 WHERE variant_id IN (?)`,
            [toRestore],
        );
    }
}

/** Writes signed movement rows for one document. */
async function insertMovements(connection, movements, type, orderId, notes) {
    if (!movements.length) return;
    await connection.query(
        `INSERT INTO inventory_transactions
            (product_id_fk, variant_id, quantity, transaction_type, order_id_fk, transaction_notes)
         VALUES ?`,
        [
            movements.map((m) => [
                m.product_id,
                m.variant_id,
                m.quantity,
                type,
                orderId,
                notes,
            ]),
        ],
    );
}

/**
 * Stock of one expiry date: only its own product's rows. A line once saved
 * with this date by mistake under another product is that product's stock,
 * not this date's (counting it once made a date look empty while its product
 * still had stock on it, so it could be deleted).
 */
async function variantQuantity(connection, variantId) {
    const [[row]] = await connection.query(
        `SELECT COALESCE(SUM(T.quantity), 0) AS quantity
         FROM inventory_transactions T
         JOIN products_variants V
             ON V.variant_id = T.variant_id
             AND V.product_id_fk = T.product_id_fk
         WHERE T.variant_id = ?`,
        [variantId],
    );
    return Number(row.quantity);
}

module.exports = {
    StockRuleError,
    toMovements,
    currentMovements,
    guard,
    insertMovements,
    variantQuantity,
};
