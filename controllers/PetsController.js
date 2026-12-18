const Pet = require("../models/PetsModel");
const moment = require("moment-timezone");

// fetch pets
exports.fetchPets = async (req, res, next) => {
	try {
		let criteria = req.body;
		let pets = await Pet.fetchPets(criteria);
		res.status(200).send(pets);
	} catch (error) {
		next(error);
	}
};

// get all
exports.getAllPets = async (req, res, next) => {
	try {
		let pets = await Pet.getAll();
		res.status(200).send(pets);
	} catch (error) {
		next(error);
	}
};

exports.getByUUID = async (req, res, next) => {
	try {
		let uuid = req.params.uuid;
		let [result] = await Pet.getByUUID(uuid);
		res.status(200).send(result);
	} catch(error) {
		next(error)
	}
}

// create
exports.createPet = async (req, res, next) => {
	try {
		const io = req.io;
		const user = req.user;
		let data = req.body;
		moment.tz.setDefault("Asia/Beirut");
		data.birthdate = moment(data.birthdate).format(`YYYY-MM-DD`);

		let [createdPet] = await Pet.create(data);

		let [result] = await Pet.getById(createdPet.insertId);

		// emit socket
		io.emit("petCreated", [result, user]);

		res.status(200).send(result);
	} catch (error) {
		next(error);
	}
};

// update
exports.updatePet = async (req, res, next) => {
	try {
		const io = req.io;
		const user = req.user;
		let data = req.body;
		moment.tz.setDefault("Asia/Beirut");
		data.birthdate = moment(data.birthdate).format(`YYYY-MM-DD`);

		await Pet.update(data);

		let [result] = await Pet.getById(data.pet_id);

		// emit socket
		io.emit("petUpdated", [result, user]);

		res.status(200).send(result);
	} catch (error) {
		next(error);
	}
};

// delete pet (soft): body { delete_reason }
exports.deletePet = async (req, res, next) => {
    try {
        const io = req.io;
        const user = req.user;
        const pet_id = req.params.id;
        const reason = String(req.body?.delete_reason ?? "").trim();

        if (!reason) {
            return res.status(400).json({ message: "A delete reason is required." });
        }
        if (reason.length > 255) {
            return res
                .status(400)
                .json({ message: "The delete reason is too long (255 characters max)." });
        }

        const [pet] = await Pet.getById(pet_id);
        if (!pet) {
            return res
                .status(404)
                .json({ message: "This profile was not found or is already deleted." });
        }

        const { reminders, reservations } = await Pet.softDelete(pet_id, {
            reason,
            userId: user?.user_id,
        });

        // emit socket
        io.emit("petDeleted", [pet, user]);

        res.status(200).json({
            message: "Pet profile has been deleted successfully!",
            hidden_reminders: reminders,
            hidden_reservations: reservations,
        });
    } catch (error) {
        next(error);
    }
};

// mark a pet deceased (admin + password, see routes): body
// { deceased_date: "YYYY-MM-DD", deceased_note? }. Cannot be undone.
exports.markDeceased = async (req, res, next) => {
    try {
        const io = req.io;
        const user = req.user;
        const pet_id = req.params.id;
        const note = String(req.body?.deceased_note ?? "").trim();
        const date = moment.tz(
            String(req.body?.deceased_date ?? ""),
            "YYYY-MM-DD",
            true,
            "Asia/Beirut",
        );

        const [pet] = await Pet.getById(pet_id);
        if (!pet) {
            return res.status(404).json({ message: "This profile was not found." });
        }
        if (pet.is_deceased) {
            return res
                .status(409)
                .json({ message: "This pet is already marked as deceased." });
        }
        if (!date.isValid()) {
            return res
                .status(400)
                .json({ message: "A valid date of death is required." });
        }
        const today = moment.tz("Asia/Beirut").format("YYYY-MM-DD");
        const deceased_date = date.format("YYYY-MM-DD");
        if (deceased_date > today) {
            return res
                .status(400)
                .json({ message: "The date of death cannot be in the future." });
        }
        if (pet.birthdate && deceased_date < String(pet.birthdate).slice(0, 10)) {
            return res.status(400).json({
                message: "The date of death cannot be before the birth date.",
            });
        }
        if (note.length > 255) {
            return res
                .status(400)
                .json({ message: "The note is too long (255 characters max)." });
        }

        const deleted = await Pet.markDeceased(pet_id, {
            date: deceased_date,
            note,
            userId: user?.user_id,
        });
        const [updated] = await Pet.getById(pet_id);

        // emit socket
        io.emit("petDeceased", [updated, user, deleted]);

        res.status(200).json({
            message: `${updated.pet_name} has been marked as deceased.`,
            pet: updated,
            deleted_reminders: deleted.reminders,
            deleted_reservations: deleted.reservations,
        });
    } catch (error) {
        next(error);
    }
};

// deleted pets
exports.getDeletedPets = async (req, res, next) => {
    try {
        const pets = await Pet.getDeleted();
        res.status(200).send(pets);
    } catch (error) {
        next(error);
    }
};

// restore a deleted pet
exports.restorePet = async (req, res, next) => {
    try {
        const io = req.io;
        const user = req.user;
        const pet_id = req.params.id;

        const restored = await Pet.restore(pet_id);
        if (!restored) {
            return res
                .status(404)
                .json({ message: "This profile was not found or is not deleted." });
        }

        const [pet] = await Pet.getById(pet_id);

        // emit socket
        io.emit("petRestored", [pet, user]);

        res.status(200).send(pet);
    } catch (error) {
        next(error);
    }
};

// ----------------------- Medical history ---------------------------
// -------------------------------------------------------------------

exports.fetchMedicalHistory = async (req, res, next) => {
	try {
		let id = req.params.id;
		let data = await Pet.fetchMedicalHistory(id);
		res.status(200).send(data);
	} catch (error) {
		next(error);
	}
};

exports.createMedicalHistory = async (req, res, next) => {
	try {
		let data = req.body;
		// fix date
		moment.tz.setDefault("Asia/Beirut");
		data.record_datetime = moment(data.record_datetime).format(
			`YYYY-MM-DD HH:mm:ss`
		);
		let createdRecord = await Pet.createMedicalHistory(data);

		let [result] = await Pet.fetchMedicalHistoryById(
			createdRecord.insertId
		);
		res.status(201).send(result);
	} catch (error) {
		next(error);
	}
};

exports.updateMedicalHistory = async (req, res, next) => {
	try {
		let data = req.body;
		await Pet.updateMedicalHistory(data);
		const [updatedHistory] = await Pet.fetchMedicalHistoryById(
			data.record_id
		);
		res.status(201).send(updatedHistory);
	} catch (error) {
		next(error);
	}
};

exports.deleteMedicalHistory = async (req, res, next) => {
	try {
		let id = req.params.id;
		await Pet.deleteMedicalHistory(id);
		res.status(202).json({
			message: "Record has been deleted successfully!",
		});
	} catch (error) {
		next(error);
	}
};
