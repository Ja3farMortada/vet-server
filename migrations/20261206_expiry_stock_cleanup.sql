-- Expiry-date stock cleanup (run manually, once).
--
-- Rule since 2026-12-06: a product with expiry dates (has_variants = 1) keeps
-- all its stock on its live expiry dates, so its quantity = sum of its dates.
-- The server now enforces this (models/StockGuard.js), but older bugs left
-- stock that is on NO date, on a DELETED date, or on ANOTHER product's date.
--
-- This inserts one correction row per such (product, date) group, with the
-- opposite quantity, so each of those groups goes back to 0. After it runs,
-- each expiry product's quantity equals the sum of its dates (the dates are
-- trusted; the stray stock is removed). Rows are type ADD/REMOVE with a
-- clear note, so they show in the product's stock history and can be traced.
--
-- Products whose dates were already wrong (e.g. negative dates) still need a
-- physical count afterwards: fix them with Correct Qty on each date.

-- 1. PREVIEW: what changes per product (run this first, nothing is written)
SELECT P.product_id,
       P.product_name,
       SUM(T.quantity) AS current_qty,
       SUM(CASE WHEN V.variant_id IS NOT NULL
                     AND V.is_deleted = 0
                     AND V.product_id_fk = T.product_id_fk
                THEN T.quantity ELSE 0 END) AS qty_after_cleanup
FROM inventory_transactions T
JOIN products P ON P.product_id = T.product_id_fk
LEFT JOIN products_variants V ON V.variant_id = T.variant_id
WHERE P.is_deleted = 0 AND P.has_variants = 1 AND P.stock_management = 1
GROUP BY P.product_id, P.product_name
HAVING current_qty <> qty_after_cleanup
ORDER BY P.product_name;

-- 2. CLEANUP
START TRANSACTION;

INSERT INTO inventory_transactions
    (product_id_fk, variant_id, quantity, transaction_type, transaction_notes, transaction_datetime)
SELECT T.product_id_fk,
       T.variant_id,
       -SUM(T.quantity),
       IF(SUM(T.quantity) > 0, 'REMOVE', 'ADD'),
       'Cleanup: stock not on a valid expiry date',
       NOW()
FROM inventory_transactions T
JOIN products P ON P.product_id = T.product_id_fk
LEFT JOIN products_variants V ON V.variant_id = T.variant_id
WHERE P.is_deleted = 0
  AND P.has_variants = 1
  AND P.stock_management = 1
  AND (T.variant_id IS NULL                      -- on no date
       OR V.variant_id IS NULL                   -- date row missing
       OR V.is_deleted = 1                       -- on a deleted date
       OR V.product_id_fk <> T.product_id_fk)    -- on another product's date
GROUP BY T.product_id_fk, T.variant_id
HAVING SUM(T.quantity) <> 0;

-- 3. CHECK: must return no rows
SELECT P.product_id, P.product_name
FROM products P
JOIN inventory_transactions T ON T.product_id_fk = P.product_id
LEFT JOIN products_variants V ON V.variant_id = T.variant_id
WHERE P.is_deleted = 0 AND P.has_variants = 1 AND P.stock_management = 1
GROUP BY P.product_id, P.product_name
HAVING SUM(T.quantity) <> SUM(CASE WHEN V.is_deleted = 0
                                    AND V.product_id_fk = T.product_id_fk
                               THEN T.quantity ELSE 0 END);

COMMIT;
