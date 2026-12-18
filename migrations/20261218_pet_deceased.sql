-- Pet deceased status (run manually, once, before deploying the server change).
-- Run after 20261218_pet_soft_delete.sql.
--
-- Marking a pet deceased is admin-only, needs the admin's password and cannot
-- be undone: the pet's reminders are deleted and its upcoming reservations
-- are deleted (past reservations stay as visit history).

ALTER TABLE pets
    ADD COLUMN is_deceased TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN deceased_date DATE NULL DEFAULT NULL,
    ADD COLUMN deceased_note VARCHAR(255) NULL DEFAULT NULL,
    ADD COLUMN deceased_marked_at DATETIME NULL DEFAULT NULL,
    ADD COLUMN deceased_marked_by INT NULL DEFAULT NULL;

-- Check:
-- SHOW COLUMNS FROM pets LIKE 'deceased%';
-- SHOW COLUMNS FROM pets LIKE 'is_deceased';
