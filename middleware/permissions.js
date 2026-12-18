const pool = require("../config/database");

/**
 * Allows the request only when the logged-in user has the given permission
 * column (e.g. "edit_pets") set in the users table.
 *
 * Read from the database rather than the token, so a permission removed in
 * Users applies right away, without waiting for the user to log in again.
 * Use after the auth middleware (needs req.user).
 */
exports.requirePermission = (column) => {
    if (!/^[a-z_]+$/.test(column)) {
        throw new Error(`Invalid permission name: ${column}`);
    }
    return async (req, res, next) => {
        try {
            const [[row]] = await pool.query(
                "SELECT ?? AS allowed FROM users WHERE user_id = ?",
                [column, req.user?.user_id],
            );
            if (!row || !Number(row.allowed)) {
                return res
                    .status(403)
                    .json({ message: "You don't have permission to do this." });
            }
            next();
        } catch (error) {
            next(error);
        }
    };
};
