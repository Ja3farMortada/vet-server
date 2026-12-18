const pool = require("../config/database");
const moment = require("moment-timezone");
const { v4: uuidv4 } = require("uuid");

const Customer = require("../models/CustomersModel");

class Pet {
    // fetch pets
    static async fetchPets(criteria) {
        let sql = `SELECT P.*, A.name, A.phone, A.phone_2, A.address, A.notes AS customer_notes
		FROM pets P
		LEFT JOIN accounts A ON P.customer_id_fk = A.account_id
		LEFT JOIN medical_history H ON P.pet_id = H.pet_id
		WHERE P.is_deleted = 0`;
        const params = [];
        if (criteria.customer_id_fk) {
            sql += ` AND P.customer_id_fk = ?`;
            params.push(`${criteria.customer_id_fk}`);
        }
        if (criteria.phone) {
            sql += ` AND A.phone = ?`;
            params.push(criteria.phone);
        }
        if (criteria.pet_name) {
            sql += ` AND P.pet_name LIKE ?`;
            params.push(`%${criteria.pet_name}%`);
        }
        if (criteria.medical_history) {
            sql += ` AND  H.medical_description LIKE ?`;
            params.push(`%${criteria.medical_history}%`);
        }

        sql += ` GROUP BY P.pet_id
		 ORDER BY pet_id DESC
        LIMIT 1000`;

        const [rows] = await pool.query(sql, params);
        return rows;
    }

    // get all pets
    static async getAll() {
        const query = `SELECT P.*, A.name, A.phone, A.phone_2, A.address, A.notes AS customer_notes
		FROM pets P
		LEFT JOIN accounts A ON P.customer_id_fk = A.account_id
		WHERE P.is_deleted = 0 ORDER BY pet_id DESC`;
        let [rows] = await pool.query(query);
        return rows;
    }

    // get by id
    static async getById(id) {
        const query = `SELECT P.*, A.name, A.phone, A.phone_2, A.address, A.notes AS customer_notes,
            DU.first_name AS deceased_marked_by_name
		FROM pets P
		LEFT JOIN accounts A ON P.customer_id_fk = A.account_id
		LEFT JOIN users DU ON DU.user_id = P.deceased_marked_by
		WHERE P.is_deleted = 0 AND pet_id = ?`;
        let [rows] = await pool.query(query, id);
        return rows;
    }

    // get by uuid
    static async getByUUID(uuid) {
        const query = `SELECT P.*, A.name, A.phone, A.phone_2, A.address, A.notes AS customer_notes,
            DU.first_name AS deceased_marked_by_name
		FROM pets P
		LEFT JOIN accounts A ON P.customer_id_fk = A.account_id
		LEFT JOIN users DU ON DU.user_id = P.deceased_marked_by
		WHERE P.is_deleted = 0 AND P.uuid = ?`;
        let [rows] = await pool.query(query, uuid);
        return rows;
    }

    // create
    static async create(data) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            let petData = {
                uuid: uuidv4(),
                profile_number: data.profile_number,
                pet_name: data.pet_name,
                species: data.species,
                breed: data.breed,
                gender: data.gender,
                birthdate: data.birthdate,
                notes: data.notes,
                customer_id_fk: data.customer_id_fk,
            };

            if (data.customer_option == "create_new") {
                // customer object
                let customerData = {
                    name: data.name,
                    phone: data.phone,
                    address: data.address,
                };
                // create customer model
                const createdCustomer = await Customer.createCustomer(
                    customerData,
                    connection,
                );

                petData.customer_id_fk = createdCustomer.insertId;
            } else if (data.customer_option == "select_customer") {
                petData.customer_id_fk = data.customer_id_fk;
            }

            const [createdPet] = await connection.query(
                `INSERT INTO pets SET ?`,
                petData,
            );

            // generate profile_number
            let [[{ profile_number }]] = await connection.query(
                `SELECT IFNULL(MAX(profile_number), 1000) + 1 AS profile_number FROM pets`,
            );

            // update profile with profile number
            await connection.query(
                `UPDATE pets SET profile_number = ? WHERE pet_id = ?`,
                [profile_number, createdPet.insertId],
            );
            await connection.commit();
            return [createdPet];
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

            // pet object
            let petData = {
                profile_number: data.profile_number,
                pet_name: data.pet_name,
                species: data.species,
                breed: data.breed,
                gender: data.gender,
                birthdate: data.birthdate,
                notes: data.notes,
                customer_id_fk: data.customer_id_fk,
            };

            await connection.query(`UPDATE pets SET ? WHERE pet_id = ?`, [
                petData,
                data.pet_id,
            ]);
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // Soft delete: the profile, its medical history, media and invoices are
    // kept; it only disappears from the app. Its reminders and reservations
    // disappear too, because their queries skip deleted pets (see
    // reminder.model.js, ReservationsModel.js), so restore() brings them back
    // unchanged.
    static async softDelete(id, { reason, userId }) {
        moment.tz.setDefault("Asia/Beirut");
        const [result] = await pool.query(
            `UPDATE pets
             SET is_deleted = 1, deleted_at = ?, deleted_by = ?, delete_reason = ?
             WHERE pet_id = ? AND is_deleted = 0`,
            [moment().format("YYYY-MM-DD HH:mm:ss"), userId || null, reason, id],
        );
        const [[{ reminders, reservations }]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM reminders WHERE pet_id = ?) AS reminders,
                (SELECT COUNT(*) FROM reservations WHERE pet_id = ? AND is_deleted = 0) AS reservations`,
            [id, id],
        );
        return {
            deleted: result.affectedRows,
            reminders: Number(reminders),
            reservations: Number(reservations),
        };
    }

    // deleted profiles, newest first, with who deleted them
    static async getDeleted() {
        const query = `SELECT P.*, A.name, A.phone, A.phone_2, A.address, A.notes AS customer_notes,
            U.first_name AS deleted_by_name,
            (SELECT COUNT(*) FROM reminders R WHERE R.pet_id = P.pet_id) AS reminders_count,
            (SELECT COUNT(*) FROM reservations V WHERE V.pet_id = P.pet_id AND V.is_deleted = 0) AS reservations_count
		FROM pets P
		LEFT JOIN accounts A ON P.customer_id_fk = A.account_id
		LEFT JOIN users U ON U.user_id = P.deleted_by
		WHERE P.is_deleted = 1
		ORDER BY P.deleted_at IS NULL, P.deleted_at DESC, P.pet_id DESC`;
        const [rows] = await pool.query(query);
        return rows;
    }

    // undo softDelete()
    static async restore(id) {
        const [result] = await pool.query(
            `UPDATE pets
             SET is_deleted = 0, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL
             WHERE pet_id = ? AND is_deleted = 1`,
            [id],
        );
        return result.affectedRows;
    }

    // The pet, when it is marked deceased (else undefined). New reminders and
    // upcoming reservations are refused for it.
    static async getDeceased(id) {
        if (!id) return undefined;
        const [[pet]] = await pool.query(
            `SELECT pet_id, pet_name, deceased_date FROM pets WHERE pet_id = ? AND is_deceased = 1`,
            [id],
        );
        return pet;
    }

    /**
     * Marks the pet deceased. Cannot be undone: all its reminders are deleted
     * and its upcoming reservations (starting from now on) are deleted the
     * same way the calendar deletes one. Past reservations, medical history,
     * media and invoices are kept.
     */
    static async markDeceased(id, { date, note, userId }) {
        moment.tz.setDefault("Asia/Beirut");
        const now = moment().format("YYYY-MM-DD HH:mm:ss");
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [[pet]] = await connection.query(
                `SELECT is_deceased FROM pets WHERE pet_id = ? AND is_deleted = 0 FOR UPDATE`,
                [id],
            );
            if (!pet) throw httpError(404, "This profile was not found.");
            if (pet.is_deceased) {
                throw httpError(409, "This pet is already marked as deceased.");
            }

            await connection.query(
                `UPDATE pets
                 SET is_deceased = 1, deceased_date = ?, deceased_note = ?,
                     deceased_marked_at = ?, deceased_marked_by = ?
                 WHERE pet_id = ?`,
                [date, note || null, now, userId || null, id],
            );
            const [reminders] = await connection.query(
                `DELETE FROM reminders WHERE pet_id = ?`,
                [id],
            );
            const [reservations] = await connection.query(
                `UPDATE reservations SET is_deleted = 1
                 WHERE pet_id = ? AND is_deleted = 0 AND start >= ?`,
                [id, now],
            );

            await connection.commit();
            return {
                reminders: reminders.affectedRows,
                reservations: reservations.affectedRows,
            };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // fetch history
    static async fetchMedicalHistory(pet_id) {
        let query = `SELECT * FROM medical_history WHERE pet_id = ? AND is_deleted = 0 ORDER BY record_datetime DESC`;

        const [rows] = await pool.query(query, pet_id);
        return rows;
    }

    // fetch history by record id
    static async fetchMedicalHistoryById(id) {
        let query = `SELECT * FROM medical_history WHERE record_id = ?`;
        const [rows] = await pool.query(query, id);
        return rows;
    }

    // create history
    static async createMedicalHistory(data) {
        let query = `INSERT INTO medical_history SET ?`;
        let [rows] = await pool.query(query, data);

        return rows;
    }

    // update history
    static async updateMedicalHistory(data) {
        console.log(data);

        let record = {
            medical_description: data.medical_description,
            record_datetime: moment(data.record_datetime).format(
                "YYYY-MM-DD HH:mm:ss",
            ),
            medical_notes: data.medical_notes,
        };
        let query = `UPDATE medical_history SET ? WHERE record_id = ?`;
        await pool.query(query, [record, data.record_id]);
    }

    // delete history
    static async deleteMedicalHistory(id) {
        let query = `UPDATE medical_history SET is_deleted = 1 WHERE record_id = ?`;
        await pool.query(query, id);
    }
}

// error with an HTTP status, answered as { message } by middleware/errorHandler
function httpError(status, message) {
    return Object.assign(new Error(message), { status });
}

module.exports = Pet;
