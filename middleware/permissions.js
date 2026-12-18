const pool = require("../config/database");
const bcrypt = require("bcryptjs");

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

/**
 * Allows the request only for an admin who re-enters their own password in
 * the request body ({ password }), for actions that cannot be undone.
 * user_type and password are read from the database, not the token. The
 * password is removed from req.body before the route handler runs.
 * Use after the auth middleware (needs req.user).
 */
exports.requireAdminPassword = async (req, res, next) => {
    try {
        const password = req.body?.password;
        if (req.body) delete req.body.password;

        const [[user]] = await pool.query(
            "SELECT user_type, password FROM users WHERE user_id = ? AND is_deleted = 0",
            [req.user?.user_id],
        );
        if (!user || user.user_type !== "admin") {
            return res
                .status(403)
                .json({ message: "Only admins can do this." });
        }
        if (
            typeof password !== "string" ||
            !password ||
            !(await bcrypt.compare(password, user.password))
        ) {
            return res.status(403).json({ message: "Incorrect password." });
        }
        next();
    } catch (error) {
        next(error);
    }
};
