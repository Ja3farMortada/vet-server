-- Clean stock left on DELETED expiry dates (run manually, once; safe to re-run).
--
-- An expiry date can only be deleted once it holds 0 stock. Older dates were
-- deleted while their product still had stock on them (e.g. product 893's
-- 2027-02-16 date: the date looked empty because another product's sale had
-- been saved on it). Since 2026-12-10 the app no longer counts rows on deleted
-- dates in a product's total; this brings those rows to 0 in the ledger too,
-- so reports and stock history agree with the totals.
--
-- History is kept: one ADD/REMOVE correction row per (product, deleted date),
-- noted 'Cleanup: stock left on a deleted expiry date'. To undo:
--   DELETE FROM inventory_transactions
--   WHERE transaction_notes = 'Cleanup: stock left on a deleted expiry date';

-- 1. PREVIEW (read only)
SELECT P.product_id,
       P.product_name,
       V.expiry_date,
       SUM(T.quantity) AS qty_on_deleted_date
FROM inventory_transactions T
JOIN products_variants V ON V.variant_id = T.variant_id
JOIN products P ON P.product_id = T.product_id_fk
WHERE V.is_deleted = 1
GROUP BY T.product_id_fk, T.variant_id, P.product_name, V.expiry_date
HAVING qty_on_deleted_date <> 0
ORDER BY P.product_name;

-- 2. CLEANUP
START TRANSACTION;

INSERT INTO inventory_transactions
    (product_id_fk, variant_id, quantity, transaction_type, transaction_notes, transaction_datetime)
SELECT T.product_id_fk,
       T.variant_id,
       -SUM(T.quantity),
       IF(SUM(T.quantity) > 0, 'REMOVE', 'ADD'),
       'Cleanup: stock left on a deleted expiry date',
       NOW()
FROM inventory_transactions T
JOIN products_variants V ON V.variant_id = T.variant_id
WHERE V.is_deleted = 1
  AND T.transaction_type IN ('SUPPLY','RETURN','DELETE','ADD','REMOVE','SALE','DISPOSE','DELIVER')
GROUP BY T.product_id_fk, T.variant_id
HAVING SUM(T.quantity) <> 0;

COMMIT;
