const pool = require("../config/database");
const Accounts = require("./AccountsModel");
const StockGuard = require("./StockGuard");
// const moment = require("moment");
const moment = require("moment-timezone");

class PurchaseOrders {
    // add order
    static async addOrder(order, items, payment) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            moment.tz.setDefault("Asia/Beirut");
            order.order_datetime = moment(order.order_datetime).format(
                `YYYY-MM-DD HH:mm:ss`
            );

            let journal_voucher;
            //insert transactions to new journal_items approch
            let query = `INSERT INTO journal_vouchers (journal_date, journal_description, total_value) VALUES (?, ?, ?)`;
            [journal_voucher] = await connection.query(query, [
                order.order_datetime,
                "Supply",
                order.total_cost,
            ]);
            order.journal_voucher_id = journal_voucher.insertId;

            // get 4011 account id
            let [_4011] = await Accounts.getIdByAccountNumber("4011", connection);

            let firstItem = {
                journal_id_fk: journal_voucher.insertId,
                journal_date: order.order_datetime,
                account_id_fk: _4011.id,
                reference_number: order.reference_number,
                partner_id_fk: order.partner_id_fk,
                currency: "USD",
                debit: 0,
                credit: order.total_cost,
                exchange_value: order.exchange_rate,
            };

            await connection.query(
                `INSERT INTO journal_items SET ?`,
                firstItem
            );

            // get account_id_fk for 6011-1 or 6011-2 (to be implemented later on and should be received from frontend)
            let [_6011] = await Accounts.getIdByAccountNumber("6011", connection);

            let secondItem = {
                journal_id_fk: journal_voucher.insertId,
                journal_date: order.order_datetime,
                account_id_fk: _6011.id,
                reference_number: order.reference_number,
                currency: "USD",
                debit: order.total_cost,
                credit: 0,
                exchange_value: order.exchange_rate,
            };

            await connection.query(
                `INSERT INTO journal_items SET ?`,
                secondItem
            );

            const [result] = await connection.query(
                `INSERT INTO purchase_orders SET ?`,
                order
            );

            let order_id = result.insertId;

            // generate invoice_number
            let [[{ number }]] = await connection.query(
                `SELECT IFNULL(MAX(CAST(SUBSTRING(invoice_number, 4) AS UNSIGNED)), 1000) + 1 AS number FROM purchase_orders`
            );

            let invoice_number = `SUP${number.toString().padStart(4, "0")}`;

            // let invoice_number = invoice.invoice_number;
            await connection.query(
                `UPDATE purchase_orders SET invoice_number = ? WHERE order_id = ?`,
                [invoice_number, order_id]
            );

            // update journal voucher number
            await connection.query(
                `UPDATE journal_vouchers SET journal_number = ? WHERE journal_id = ?`,
                [invoice_number, journal_voucher.insertId]
            );

            let invoice_map = Array.from(items).map(function (item) {
                return [
                    order_id,
                    item.product_id,
                    item.product_name,
                    item.quantity,
                    item.unit_price,
                    item.variant_id,
                ];
            });

            await connection.query(
                `INSERT INTO purchase_order_items (order_id_fk, product_id_fk, product_name, quantity,  unit_cost_usd, variant_id) VALUES ?`,
                [invoice_map]
            );

            // modify qty for stock managed items
            let product_ids = [];
            let added_products_costs = [];

            items.forEach((element) => {
                if (element.stock_management == 1) {
                    product_ids.push(element["product_id"]);
                    added_products_costs.push({
                        product_id: element["product_id"],
                        quantity: element["quantity"],
                        unit_cost: element["unit_price"],
                    });
                }
            });

            // put supplied qty into stock (stock managed items only)
            const movements = await StockGuard.toMovements(connection, items, 1);
            await StockGuard.guard(connection, movements);
            await StockGuard.insertMovements(
                connection,
                movements,
                "SUPPLY",
                order_id,
                invoice_number,
            );

            if (product_ids.length > 0) {
                //calculate avg cost and new unit_cost for each item
                let product_ids_str = product_ids.join(",");
                let [old_avg_cost] = await connection.query(
                    `SELECT product_id, coalesce(p.avg_cost_usd , unit_cost_usd) avg_cost_usd, unit_cost_usd FROM products p WHERE product_id IN  (${product_ids_str})`
                );
                let [product_qty] = await connection.query(
                    `SELECT it.product_id_fk, coalesce(sum(it.quantity),0) qty FROM inventory_transactions it LEFT JOIN products_variants v ON v.variant_id = it.variant_id WHERE it.product_id_fk IN (${product_ids_str}) AND (it.variant_id IS NULL OR v.is_deleted = 0) GROUP BY it.product_id_fk`
                );

                let products_avg_cost = {};
                let queries = "";

                added_products_costs.forEach((element) => {
                    let product_id = element.product_id;
                    let quantity = element.quantity;
                    let unit_cost = parseFloat(element.unit_cost);

                    let old_cost = old_avg_cost.find(
                        (item) => item.product_id === product_id
                    );
                    let old_qty = product_qty.find(
                        (item) => item.product_id_fk === product_id
                    );

                    let old_avg = old_cost
                        ? parseFloat(old_cost.avg_cost_usd)
                        : unit_cost;
                    let old_unit_cost = old_cost
                        ? parseFloat(old_cost.unit_cost_usd)
                        : unit_cost;

                    let old_qty_val = old_qty ? parseFloat(old_qty.qty) : 0;

                    let new_avg =
                        (old_avg * old_qty_val + unit_cost * quantity) /
                        (old_qty_val + quantity);
                    products_avg_cost[product_id] = new_avg;

                    let max_cost = Math.max(old_unit_cost, unit_cost);

                    queries += `UPDATE products SET avg_cost_usd = ${new_avg}, unit_cost_usd = ${max_cost} WHERE product_id = ${product_id};`;
                });

                await connection.query(queries);
            }

            if (payment) {
                payment.payment_date = moment(payment.payment_date).format(
                    `YYYY-MM-DD HH:mm:ss`
                );

                let [[{ number }]] = await connection.query(
                    `SELECT IFNULL(MAX(CAST(SUBSTRING(journal_number , 4) AS UNSIGNED)), 1000) + 1 AS number FROM journal_vouchers jv where journal_number like 'REC%'`
                );

                let payment_number = `REC${number.toString().padStart(4, "0")}`;

                //insert to vouchers and journal_items
                let query = `INSERT INTO journal_vouchers ( journal_number, journal_date, journal_description, total_value, journal_notes) VALUES (?, ?, ?, ?, ?)`;
                const [journal_voucher] = await connection.query(query, [
                    payment_number,
                    payment.payment_date,
                    "Supplier Payment",
                    payment.amount,
                    payment.journal_notes,
                ]);

                let [_531] = await Accounts.getIdByAccountNumber("531", connection);

                const firstItem = {
                    journal_id_fk: journal_voucher.insertId,
                    journal_date: payment.payment_date,
                    account_id_fk: _531.id,
                    reference_number: payment.reference_number,
                    currency: "USD",
                    debit: 0,
                    credit: payment.amount,
                    exchange_value: payment.exchange_rate,
                };

                await connection.query(
                    `INSERT INTO journal_items SET ?`,
                    firstItem
                );

                let [_401] = await Accounts.getIdByAccountNumber("401", connection);
                const secondItem = {
                    journal_id_fk: journal_voucher.insertId,
                    journal_date: payment.payment_date,
                    account_id_fk: _401.id,
                    reference_number: payment.reference_number,
                    partner_id_fk: payment.partner_id_fk,
                    currency: "USD",
                    debit: payment.amount,
                    credit: 0,
                    exchange_value: payment.exchange_rate,
                };
                await connection.query(
                    `INSERT INTO journal_items SET ?`,
                    secondItem
                );
            }

            await connection.commit();
            return { order: order_id };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // edit order
    static async editOrder(order, items) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            let order_id = order.order_id;

            //check existing order for user
            let [[orderCheck]] = await connection.query(
                `SELECT * FROM purchase_orders WHERE order_id = ?`,
                [order_id]
            );
            if (!orderCheck) throw new Error("Order not found");

            // replace the invoice's stock movements with the edited lines
            const previous = await StockGuard.currentMovements(
                connection,
                order_id,
                "SUPPLY"
            );
            const movements = await StockGuard.toMovements(connection, items, 1);
            await StockGuard.guard(connection, movements, previous);

            await connection.query(
                `DELETE FROM inventory_transactions WHERE order_id_fk = ? AND transaction_type = 'SUPPLY'`,
                [order_id]
            );
            await StockGuard.insertMovements(
                connection,
                movements,
                "SUPPLY",
                order_id,
                orderCheck.invoice_number
            );

            let product_ids = [];
            let added_products_costs = [];
            items.forEach((element) => {
                product_ids.push(element.product_id);
                added_products_costs.push({
                    product_id: element.product_id,
                    quantity: element.quantity,
                    unit_cost: element["unit_price"],
                });
            });

            //delete voucher and items
            let deleteVoucherQuery = `DELETE FROM journal_vouchers WHERE journal_id = ?`;
            await connection.query(
                deleteVoucherQuery,
                orderCheck.journal_voucher_id
            );

            let deleteJournalItemsQuery = `DELETE FROM journal_items WHERE journal_id_fk = ?`;
            await connection.query(
                deleteJournalItemsQuery,
                orderCheck.journal_voucher_id
            );

            // delete old items
            let deleteItemsQuery = `DELETE FROM purchase_order_items WHERE order_id_fk = ?`;
            await connection.query(deleteItemsQuery, order_id);

            // delete old invoice
            let deleteOrderQuery = `DELETE FROM purchase_orders WHERE order_id = ?`;
            await connection.query(deleteOrderQuery, order_id);

            // insert the new order

            // fix date
            order.order_datetime = moment(order.order_datetime).format(
                `YYYY-MM-DD HH:mm:ss`
            );

            // fix invoice number
            order.invoice_number = `SUP${order.invoice_number.padStart(
                4,
                "0"
            )}`;

            //insert to vouchers and journal_items
            let query = `INSERT INTO journal_vouchers (journal_id, journal_number, journal_date, journal_description, total_value) VALUES (?, ?, ?, ?, ?)`;
            const [journal_voucher] = await connection.query(query, [
                orderCheck.journal_voucher_id,
                order.invoice_number,
                order.order_datetime,
                "Supply",
                order.total_cost,
            ]);
            order.journal_voucher_id = journal_voucher.insertId;

            let [_4011] = await Accounts.getIdByAccountNumber("4011", connection);

            const firstItem = {
                journal_id_fk: journal_voucher.insertId,
                journal_date: order.order_datetime,
                account_id_fk: _4011.id,
                reference_number: order.reference_number,
                partner_id_fk: order.partner_id_fk,
                currency: "USD",
                debit: 0,
                credit: order.total_cost,
            };

            await connection.query(
                `INSERT INTO journal_items SET ?`,
                firstItem
            );

            let [_6011] = await Accounts.getIdByAccountNumber("6011", connection);
            const secondItem = {
                journal_id_fk: journal_voucher.insertId,
                journal_date: order.order_datetime,
                account_id_fk: _6011.id,
                reference_number: order.reference_number,
                partner_id_fk: null,
                currency: "USD",
                debit: order.total_cost,
                credit: 0,
            };

            await connection.query(
                `INSERT INTO journal_items SET ?`,
                secondItem
            );

            order.exchange_rate = orderCheck.exchange_rate;
            // insert query
            const [new_order] = await connection.query(
                `INSERT INTO purchase_orders SET ?`,
                order
            );

            let invoice_map = Array.from(items).map(function (item) {
                return [
                    order_id,
                    item.product_id,
                    item.variant_id,
                    item.product_name,
                    item.quantity,
                    item.unit_price,
                    item.unit_abbreviation,
                    item.product_unit_id,
                ];
            });

            await connection.query(
                `INSERT INTO purchase_order_items (order_id_fk, product_id_fk, variant_id, product_name, quantity,  unit_cost_usd, product_unit_abbreviation, product_unit_id ) VALUES ?`,
                [invoice_map]
            );

            if (product_ids.length > 0) {
                //calculate avg cost and new unit_cost for each item
                let product_ids_str = product_ids.join(",");
                let [old_avg_cost] = await connection.query(
                    `SELECT product_id, coalesce(p.avg_cost_usd , unit_cost_usd) avg_cost_usd, unit_cost_usd FROM products p WHERE product_id IN  (${product_ids_str})`
                );
                let [product_qty] = await connection.query(
                    `SELECT it.product_id_fk, coalesce(sum(it.quantity),0) qty FROM inventory_transactions it LEFT JOIN products_variants v ON v.variant_id = it.variant_id WHERE it.product_id_fk IN (${product_ids_str}) AND (it.variant_id IS NULL OR v.is_deleted = 0) GROUP BY it.product_id_fk`
                );

                let products_avg_cost = {};
                let queries = "";

                added_products_costs.forEach((element) => {
                    let product_id = element.product_id;
                    let quantity = element.quantity;
                    let unit_cost = parseFloat(element.unit_cost);

                    let old_cost = old_avg_cost.find(
                        (item) => item.product_id === product_id
                    );
                    let old_qty = product_qty.find(
                        (item) => item.product_id_fk === product_id
                    );

                    let old_avg = old_cost
                        ? parseFloat(old_cost.avg_cost_usd)
                        : unit_cost;
                    let old_unit_cost = old_cost
                        ? parseFloat(old_cost.unit_cost_usd)
                        : unit_cost;

                    const old_qty_val = Math.max(0, Number(old_qty?.qty ?? 0));

                    let new_avg =
                        (old_avg * old_qty_val + unit_cost * quantity) /
                        (old_qty_val + quantity);
                    products_avg_cost[product_id] = new_avg;

                    let max_cost = Math.max(old_unit_cost, unit_cost);

                    queries += `UPDATE products SET avg_cost_usd = ${new_avg}, unit_cost_usd = ${max_cost} WHERE product_id = ${product_id};`;
                });

                await connection.query(queries);
            }

            await connection.commit();
            return new_order.insertId;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // delete invoice
    static async deleteOrder(order_id) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            //check existing order for user
            let [[orderCheck]] = await connection.query(
                `
				SELECT * FROM purchase_orders WHERE order_id = ?`,
                [order_id]
            );
            if (!orderCheck) throw new Error("Order not found");

            // add deleted items to inventory transactions
            // await connection.query(
            // 	`INSERT INTO inventory_transactions (product_id_fk, transaction_type, quantity, order_id_fk, transaction_notes) SELECT product_id_fk, 'DELETE', -quantity, order_id_fk, '${orderCheck.invoice_number}' FROM purchase_order_items WHERE order_id_fk = ?`,
            // 	[order_id]
            // );

            // supplied qty leaves stock; a deleted expiry date it went to is
            // restored so the (now negative) stock stays visible
            const previous = await StockGuard.currentMovements(
                connection,
                order_id,
                "SUPPLY"
            );
            await StockGuard.guard(connection, [], previous);

            // delete from inventory transactions
            await connection.query(
                `DELETE FROM inventory_transactions WHERE order_id_fk = ? AND transaction_type = 'SUPPLY'`,
                [order_id]
            );

            //delete voucher and items
            let deleteVoucherQuery = `DELETE FROM journal_vouchers WHERE journal_id = ?`;
            await connection.query(
                deleteVoucherQuery,
                orderCheck.journal_voucher_id
            );

            let deleteJournalItemsQuery = `DELETE FROM journal_items WHERE journal_id_fk = ?`;
            await connection.query(
                deleteJournalItemsQuery,
                orderCheck.journal_voucher_id
            );

            // delete old items
            let deleteItemsQuery = `DELETE FROM purchase_order_items WHERE order_id_fk = ?`;
            await connection.query(deleteItemsQuery, order_id);

            // delete old invoice
            let deleteOrderQuery = `DELETE FROM purchase_orders WHERE order_id = ?`;
            await connection.query(deleteOrderQuery, order_id);

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // get added order
    static async getAddedOrderById(order_id) {
        const [order] = await pool.query(
            `SELECT * FROM purchase_orders WHERE order_id = ?`,
            [order_id]
        );
        return order;
    }
}

module.exports = PurchaseOrders;
