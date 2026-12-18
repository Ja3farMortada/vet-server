-- Pet profile soft delete (run manually, once, before deploying the server change).
--
-- pets.is_deleted already exists; this adds who/when/why so a wrong delete can
-- be seen and undone from Profiles → Deleted.
--
-- Reminders need no change: a deleted pet's reminders are hidden by the reminder
-- queries themselves (they join pets.is_deleted), so restoring the profile
-- brings them back as they were.

ALTER TABLE pets
    ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL AFTER is_deleted,
    ADD COLUMN deleted_by INT NULL DEFAULT NULL AFTER deleted_at,
    ADD COLUMN delete_reason VARCHAR(255) NULL DEFAULT NULL AFTER deleted_by;

-- Check:
-- SHOW COLUMNS FROM pets LIKE 'delete%';
