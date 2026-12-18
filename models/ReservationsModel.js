const pool = require("../config/database");
const Customer = require("../models/CustomersModel");

// A deleted pet profile takes its reservations with it: the lists below skip
// reservations whose pet is deleted, so restoring the profile brings them back
// untouched (same as reminders, see reminder.model.js). Needs
// "LEFT JOIN pets P ON R.pet_id = P.pet_id". Reservations with no pet are kept.
const LIVE_PET = "COALESCE(P.is_deleted, 0) = 0";

// ─── Migration (run once, manually) ──────────────────────────────────────────
// Adds the per-reservation text colour. Defaulted to white so every existing
// row stays legible without a backfill (safe migration).
//
// ALTER TABLE reservations
//   ADD COLUMN textColor VARCHAR(9) NOT NULL DEFAULT '#ffffff' AFTER borderColor;

class Reservation {
    // get all reservations
    static async getAll() {
        let query = `SELECT R.*,
        A.name AS title,
        A.phone,
        P.pet_name,
        P.species,
        P.breed,
        P.gender,
        O.option_id,
        O.option_label
        FROM reservations R
        LEFT JOIN accounts A ON R.customer_id_fk = A.account_id
        LEFT JOIN pets P ON R.pet_id = P.pet_id
        LEFT JOIN reservation_options O ON R.option_id = O.option_id
        WHERE R.is_deleted = 0 AND ${LIVE_PET}`;
        const [result] = await pool.query(query);

        return result;
    }

    // lightweight search for the calendar quick-find (owner, pet, phone,
    // reservation number, notes). Returns only what the UI needs to locate a
    // reservation on the calendar — never the full event payload.
    static async search(q, limit = 25) {
        const term = `%${q}%`;
        // LIKE is case-insensitive under MySQL's default *_ci collations.
        let query = `SELECT
            R.id AS id,
            A.name AS ownerName,
            P.pet_name AS petName,
            A.phone AS phone,
            A.phone_2 AS phone_2,
            CAST(R.id AS CHAR) AS reservationNumber,
            R.start AS start,
            R.end AS end,
            R.notes AS notes
        FROM reservations R
        LEFT JOIN accounts A ON R.customer_id_fk = A.account_id
        LEFT JOIN pets P ON R.pet_id = P.pet_id
        WHERE R.is_deleted = 0
          AND ${LIVE_PET}
          AND (
            A.name LIKE ?
            OR P.pet_name LIKE ?
            OR A.phone LIKE ?
            OR A.phone_2 LIKE ?
            OR CAST(R.id AS CHAR) LIKE ?
            OR R.notes LIKE ?
          )
        ORDER BY R.start DESC
        LIMIT ?`;
        const params = [term, term, term, term, term, term, limit];
        const [result] = await pool.query(query, params);

        return result;
    }

    // get reservations by pet
    static async getByPetId(pet_id) {
        let query = `SELECT R.*,
        A.name AS title,
        A.phone,
        P.pet_name,
        P.species,
        P.breed,
        P.gender,
        O.option_id,
        O.option_label,
        O.option_color
        FROM reservations R
        LEFT JOIN accounts A ON R.customer_id_fk = A.account_id
        LEFT JOIN pets P ON R.pet_id = P.pet_id
        LEFT JOIN reservation_options O ON R.option_id = O.option_id
        WHERE R.is_deleted = 0 AND R.pet_id = ? AND ${LIVE_PET}
        ORDER BY R.start DESC`;
        const [result] = await pool.query(query, [pet_id]);

        return result;
    }

    // get by id
    static async getById(id) {
        let query = `SELECT R.*,
        A.name AS title,
        A.phone,
        P.pet_name,
        P.species,
        P.breed,
        P.gender,
        O.option_id,
        O.option_label
        FROM reservations R
        LEFT JOIN accounts A ON R.customer_id_fk = A.account_id
        LEFT JOIN pets P ON R.pet_id = P.pet_id
        LEFT JOIN reservation_options O ON R.option_id = O.option_id
        WHERE R.is_deleted = 0 AND R.id = ?`;
        const [result] = await pool.query(query, [id]);
        return result;
    }

    // create
    static async create(data) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            let reservationData = {
                start: data.start,
                end: data.end,
                backgroundColor: data.backgroundColor,
                borderColor: data.backgroundColor,
                textColor: data.textColor || "#ffffff",
                notes: data.notes,
                pet_id: data.pet_id,
                is_confirmed: data.is_confirmed,
                option_id: data.option_id,
                // NULL is valid — the calendar treats it as the default (left) side
                reservation_type: data.reservation_type ?? null,
            };

            if (data.customer_id_fk) {
                reservationData.customer_id_fk = data.customer_id_fk;
            }

            let query = `INSERT INTO reservations SET ?`;
            const [rows] = await connection.query(query, reservationData);

            await connection.commit();
            return rows;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // update
    static async update(data) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            let reservationData = {
                start: data.start,
                end: data.end,
                backgroundColor: data.backgroundColor,
                borderColor: data.backgroundColor,
                textColor: data.textColor || "#ffffff",
                notes: data.notes,
                pet_id: data.pet_id,
                is_confirmed: data.is_confirmed,
                option_id: data.option_id,
                // NULL is valid — the calendar treats it as the default (left) side
                reservation_type: data.reservation_type ?? null,
            };

            reservationData.customer_id_fk = data.customer_id_fk;

            let query = `UPDATE reservations SET ? WHERE id = ?`;
            const [rows] = await connection.query(query, [
                reservationData,
                data.id,
            ]);

            await connection.commit();
            return rows;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        // data.borderColor = data.backgroundColor;
        // let query = `UPDATE reservations SET ? WHERE id = ?`;
        // await pool.query(query, [data, data.id]);
    }

    // delete
    static async delete(id) {
        await pool.query(
            `UPDATE reservations SET is_deleted = 1 WHERE id = ?`,
            id,
        );
    }
}

module.exports = Reservation;
