const pool = require("../config/database");
const moment = require("moment-timezone");
const StockGuard = require("./StockGuard");
const { StockRuleError } = StockGuard;

class Product {
    // get all products
    static async getAll() {
        const query = `SELECT
					P.*,
					C.category_id,
					C.group_id_fk,
        			C.category_name,
					G.group_id,
					G.group_name,
              		COALESCE(t.quantity, 0) AS quantity,
							
					CASE WHEN P.has_variants = 1 THEN (
						SELECT JSON_ARRAYAGG(
								JSON_OBJECT(
										'variant_id', V.variant_id,
										'product_id_fk', V.product_id_fk,
										'expiry_date', V.expiry_date,
										'variant_quantity', COALESCE(vt.quantity, 0),
										'is_deleted', V.is_deleted
								)
						)
						FROM products_variants V
						LEFT JOIN (
							SELECT 
								variant_id,
								SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
							FROM inventory_transactions
							GROUP BY variant_id
						) vt ON V.variant_id = vt.variant_id
						WHERE V.product_id_fk = P.product_id
						AND V.is_deleted = 0)
						ELSE NULL
					END AS variants_records
		
        		FROM products P
	
        		LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
				LEFT JOIN category_groups G ON C.group_id_fk = G.group_id
        		LEFT JOIN (
        			SELECT
						COALESCE(product_id_fk, NULL) AS product_id_fk,
        				SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
        			FROM inventory_transactions
        			GROUP BY product_id_fk
        		) t ON P.product_id = t.product_id_fk
        		WHERE P.is_deleted = 0
        		ORDER BY P.product_id ASC;`;

        const [result] = await pool.query(query);
        return result;
    }

    // get all deleted products
    static async getDeleted() {
        const query = `SELECT
					P.*,
					C.category_id,
					C.group_id_fk,
        			C.category_name,
					G.group_id,
					G.group_name
        		FROM products P
        		LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
				LEFT JOIN category_groups G ON C.group_id_fk = G.group_id
        		WHERE P.is_deleted = 1
        		ORDER BY P.product_id ASC;`;

        const [result] = await pool.query(query);
        return result;
    }

    // get by category_id
    static async getByCategory(category_id) {
        const [rows] = await pool.query(
            `SELECT
					P.*,
	    			C.category_id,
					C.group_id_fk,
        			C.category_name,
					G.group_id,
					G.group_name,
	          		COALESCE(t.quantity, 0) AS quantity,

					CASE WHEN P.has_variants = 1 THEN (
						SELECT JSON_ARRAYAGG(
								JSON_OBJECT(
										'variant_id', V.variant_id,
										'product_id_fk', V.product_id_fk,
										'expiry_date', V.expiry_date,
										'variant_quantity', COALESCE(vt.quantity, 0)
								)
						)
						FROM products_variants V
						LEFT JOIN (
							SELECT
								variant_id,
								SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
							FROM inventory_transactions
							GROUP BY variant_id
						) vt ON V.variant_id = vt.variant_id
						WHERE V.product_id_fk = P.product_id
						AND V.is_deleted = 0)
						ELSE NULL
					END AS variants_records

	    		FROM products P

	    		LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
				LEFT JOIN category_groups G ON C.group_id_fk = G.group_id
	    		LEFT JOIN (
	    			SELECT
						COALESCE(product_id_fk, NULL) AS product_id_fk,
	    				SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
	    				+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
	    				+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
	    				+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
	    				+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
	    				+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
	    			FROM inventory_transactions
	    			GROUP BY product_id_fk
	    		) t ON P.product_id = t.product_id_fk
	    		WHERE P.is_deleted = 0
				AND P.category_id_fk = ?
	    		ORDER BY P.product_id ASC;`,
            [category_id]
        );
        return rows;
    }

    // get by product_id
    static async getById(product_id) {
        const [rows] = await pool.query(
            `SELECT
					P.*,
        			C.category_id,
					C.group_id_fk,
        			C.category_name,
					G.group_id,
					G.group_name,
              		COALESCE(t.quantity, 0) AS quantity,
							
					CASE WHEN P.has_variants = 1 THEN (
						SELECT JSON_ARRAYAGG(
								JSON_OBJECT(
										'variant_id', V.variant_id,
										'product_id_fk', V.product_id_fk,
										'expiry_date', V.expiry_date,
										'variant_quantity', COALESCE(vt.quantity, 0)
								)
						)
						FROM products_variants V
						LEFT JOIN (
							SELECT 
								variant_id,
								SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
							FROM inventory_transactions
							GROUP BY variant_id
						) vt ON V.variant_id = vt.variant_id
						WHERE V.product_id_fk = P.product_id
						AND V.is_deleted = 0)
						ELSE NULL
					END AS variants_records
		
        		FROM products P
	
        		LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
				LEFT JOIN category_groups G ON C.group_id_fk = G.group_id
        		LEFT JOIN (
        			SELECT
						COALESCE(product_id_fk, NULL) AS product_id_fk,
        				SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
        			FROM inventory_transactions
        			GROUP BY product_id_fk
        		) t ON P.product_id = t.product_id_fk
        		WHERE P.is_deleted = 0
				AND P.product_id = ?
        		ORDER BY P.product_id ASC;`,
            [product_id]
        );
        return rows;
    }

    static async getByBarcode(barcode) {
        const [rows] = await pool.query(
            `SELECT
					P.*,
        			C.category_id,
					C.group_id_fk,
        			C.category_name,
					G.group_id,
					G.group_name,
              		COALESCE(t.quantity, 0) AS quantity,
							
					CASE WHEN P.has_variants = 1 THEN (
						SELECT JSON_ARRAYAGG(
								JSON_OBJECT(
										'variant_id', V.variant_id,
										'expiry_date', V.expiry_date,
										'variant_quantity', COALESCE(vt.quantity, 0)
								)
						)
						FROM products_variants V
						LEFT JOIN (
							SELECT 
								variant_id,
								SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
								+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
							FROM inventory_transactions
							GROUP BY variant_id
						) vt ON V.variant_id = vt.variant_id
						WHERE V.product_id_fk = P.product_id
						AND V.is_deleted = 0)
						ELSE NULL
					END AS variants_records
		
        		FROM products P
	
        		LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
				LEFT JOIN category_groups G ON C.group_id_fk = G.group_id
        		LEFT JOIN (
        			SELECT
						COALESCE(product_id_fk, NULL) AS product_id_fk,
        				SUM(CASE WHEN transaction_type = 'SUPPLY' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'RETURN' THEN quantity ELSE 0 END)
						+ SUM(CASE WHEN transaction_type = 'DELETE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'ADD' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'REMOVE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'SALE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DISPOSE' THEN quantity ELSE 0 END)
        				+ SUM(CASE WHEN transaction_type = 'DELIVER' THEN quantity ELSE 0 END) AS quantity
        			FROM inventory_transactions
        			GROUP BY product_id_fk
        		) t ON P.product_id = t.product_id_fk
        		WHERE P.is_deleted = 0
				AND P.barcode = ?
        		ORDER BY P.product_id ASC;`,
            [barcode]
        );
        return rows;
    }

    // create new product
    static async create(data) {
        const connection = await pool.getConnection();
        try {
            // begin transaction
            await connection.beginTransaction();

            let product = {
                category_id_fk: data.category_id_fk,
                barcode: data.barcode,
                product_name: data.product_name,
                unit_cost_usd: data.unit_cost_usd,
                unit_price_usd: data.unit_price_usd,
                product_notes: data.product_notes,
                low_stock_threshold: data.low_stock_threshold,
                stock_management: data.stock_management,
                has_variants: data.has_variants,
            };
            // // insert into product table
            const [rows] = await connection.query(
                `INSERT INTO products SET ?`,
                product
            );

            // An expiry-date product has no date yet, so it starts at 0:
            // its stock is added per expiry date (supply / correct qty).
            if (data.stock_management && !data.has_variants && data.quantity) {
                await connection.query(
                    `INSERT INTO inventory_transactions (product_id_fk, quantity, transaction_type, transaction_notes) VALUES (?, ?, 'ADD', 'Initial Quantity');`,
                    [rows.insertId, data.quantity]
                );
            }

            // // commit transaction
            await connection.commit();

            return rows;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // update existing product
    static async update(data) {
        const connection = await pool.getConnection();
        try {
            // begin transaction
            await connection.beginTransaction();

            let product = {
                category_id_fk: data.category_id_fk,
                barcode: data.barcode,
                product_name: data.product_name,
                unit_cost_usd: data.unit_cost_usd,
                unit_price_usd: data.unit_price_usd,
                product_notes: data.product_notes,
                stock_management: data.stock_management,
                low_stock_threshold: data.low_stock_threshold,
                has_variants: data.has_variants || false,
            };

            const [[current]] = await connection.query(
                `SELECT has_variants FROM products WHERE product_id = ? FOR UPDATE`,
                [data.product_id]
            );
            if (!current) throw new StockRuleError("Product not found");

            // update product table
            await connection.query(
                `UPDATE products SET ? WHERE product_id = ?`,
                [product, data.product_id]
            );

            // Turning expiry dates ON: the existing stock is not on any date,
            // so it is zeroed first (and any old date left from a previous
            // time expiry dates were on). Stock is then added per date.
            if (product.has_variants && current.has_variants != 1) {
                await this.#zeroStock(
                    connection,
                    data.product_id,
                    "Stock reset: expiry dates enabled"
                );
            }

            // commit transaction
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // delete product
    static async delete(id) {
        const connection = await pool.getConnection();
        try {
            // begin transaction
            await connection.beginTransaction();

            // delete from product table
            await connection.query(
                `UPDATE products SET is_deleted = 1, barcode = NULL WHERE product_id = ?`,
                id
            );

            // delete transactions
            await connection.query(
                `DELETE FROM inventory_transactions WHERE product_id_fk = ?`,
                id
            );

            // commit transaction
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // restore deleted product
    static async restore(id) {
        const connection = await pool.getConnection();
        try {
            // begin transaction
            await connection.beginTransaction();

            // restore product table
            await connection.query(
                `UPDATE products SET is_deleted = 0 WHERE product_id = ?`,
                id
            );

            // commit transaction
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Inserts the rows that bring every date (and the undated part) of a
     * product back to 0, so its total stock becomes 0.
     */
    static async #zeroStock(connection, product_id, note) {
        const [groups] = await connection.query(
            `SELECT variant_id, SUM(quantity) AS quantity
             FROM inventory_transactions
             WHERE product_id_fk = ?
             GROUP BY variant_id
             HAVING SUM(quantity) <> 0`,
            [product_id]
        );
        if (!groups.length) return;

        moment.tz.setDefault("Asia/Beirut");
        const now = moment().format(`YYYY-MM-DD HH:mm:ss`);
        await connection.query(
            `INSERT INTO inventory_transactions
                (product_id_fk, variant_id, quantity, transaction_type, transaction_notes, transaction_datetime)
             VALUES ?`,
            [
                groups.map((g) => [
                    product_id,
                    g.variant_id,
                    -Number(g.quantity),
                    Number(g.quantity) > 0 ? "REMOVE" : "ADD",
                    note,
                    now,
                ]),
            ]
        );
    }

    // update stock qty manually
    static async updateStock(data) {
        const quantity = Number(data.quantity);
        if (!(quantity > 0)) {
            throw new StockRuleError("Quantity must be greater than 0.");
        }
        if (!["ADD", "REMOVE"].includes(data.transaction_type)) {
            throw new StockRuleError("Choose Add or Remove.");
        }

        const signed = data.transaction_type === "REMOVE" ? -quantity : quantity;

        // products with expiry dates may only change stock on one of them
        const movements = await StockGuard.toMovements(
            pool,
            [
                {
                    product_id: data.product_id_fk,
                    variant_id: data.variant_id,
                    quantity: signed,
                },
            ],
            1
        );
        if (!movements.length) {
            throw new StockRuleError("This product has no stock management.");
        }
        await StockGuard.guard(pool, movements);

        moment.tz.setDefault("Asia/Beirut");

        await pool.query(`INSERT INTO inventory_transactions SET ?`, {
            product_id_fk: movements[0].product_id,
            variant_id: movements[0].variant_id,
            quantity: movements[0].quantity,
            transaction_type: data.transaction_type,
            transaction_notes: data.transaction_notes,
            transaction_datetime: moment().format(`YYYY-MM-DD HH:mm:ss`),
        });
    }

    static async getHistoryById(id) {
        // const query = `SELECT
        // T.*,
        // V.expiry_date
        // FROM inventory_transactions T
        // LEFT JOIN products_variants V ON V.variant_id = T.variant_id
        // WHERE T.product_id_fk = ? AND T.is_deleted = 0 ORDER BY T.transaction_datetime DESC LIMIT 100`;

        const query = `SELECT
			T.*,
			V.expiry_date,
			SUM(T.quantity) OVER (
				PARTITION BY T.product_id_fk
				ORDER BY T.transaction_datetime
				ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
			) AS balance
			FROM inventory_transactions T
			LEFT JOIN products_variants V ON V.variant_id = T.variant_id
			WHERE T.product_id_fk = ?
			AND T.is_deleted = 0
			ORDER BY T.transaction_datetime DESC
			LIMIT 10000;`;
        let [rows] = await pool.query(query, id);
        return rows;
    }

    // get units of measure
    static async getUnits() {
        const [rows] = await pool.query(
            `SELECT * FROM units_of_measure WHERE is_deleted = 0`
        );
        return rows;
    }

    // generate barcode
    static async generateBarcode() {
        let generatedBarcode = "9"; // prefix number 9 to keep record of manually generated barcodes
        for (let i = 0; i < 11; i++) {
            generatedBarcode += Math.floor(Math.random() * 10); // Append a random digit
        }

        const [[barcodeExist]] = await pool.query(
            `SELECT barcode FROM products WHERE barcode = ?`,
            generatedBarcode
        );

        if (barcodeExist) {
            this.generateBarcode();
        } else {
            return generatedBarcode;
        }
    }

    // get expired products
    static async getExpiredProducts(months) {
        const query = `SELECT
            P.*,
            C.category_id,
            C.group_id_fk,
            C.category_name,
            G.group_id,
            G.group_name,
            COALESCE(t.quantity, 0) AS quantity,
            V.variant_id,
            V.expiry_date,
            vt.quantity AS variant_quantity

        FROM products P

        INNER JOIN products_variants V ON V.product_id_fk = P.product_id

        INNER JOIN (
            SELECT 
                variant_id,
                SUM(
                    CASE 
                        WHEN transaction_type IN (
                            'SUPPLY','RETURN','DELETE','ADD',
                            'REMOVE','SALE','DISPOSE','DELIVER'
                        )
                        THEN quantity 
                        ELSE 0 
                    END
                ) AS quantity
            FROM inventory_transactions
            GROUP BY variant_id
            HAVING quantity > 0
        ) vt ON vt.variant_id = V.variant_id

        LEFT JOIN products_categories C ON P.category_id_fk = C.category_id
        LEFT JOIN category_groups G ON C.group_id_fk = G.group_id

        LEFT JOIN (
            SELECT
                product_id_fk,
                SUM(
                    CASE 
                        WHEN transaction_type IN (
                            'SUPPLY','RETURN','DELETE','ADD',
                            'REMOVE','SALE','DISPOSE','DELIVER'
                        )
                        THEN quantity 
                        ELSE 0 
                    END
                ) AS quantity
            FROM inventory_transactions
            GROUP BY product_id_fk
        ) t ON t.product_id_fk = P.product_id

        WHERE P.is_deleted = 0
        AND V.is_deleted = 0
        AND V.expiry_date IS NOT NULL
        AND V.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? MONTH)

        ORDER BY V.expiry_date ASC;`;
        let [rows] = await pool.query(query, [months]);
        return rows;
    }
}

module.exports = Product;
