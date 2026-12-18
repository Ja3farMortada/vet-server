const Reservation = require("../models/ReservationsModel");
const moment = require("moment-timezone");
const Pet = require("../models/PetsModel");

// A deceased pet gets no upcoming reservations (they were deleted when it was
// marked deceased); its past reservations can still be edited. `start` is
// "YYYY-MM-DD HH:mm:ss" Beirut time. Returns the error message, or null.
const deceasedPetError = async (pet_id, start) => {
    const now = moment.tz("Asia/Beirut").format("YYYY-MM-DD HH:mm:ss");
    if (!pet_id || start < now) return null;
    const pet = await Pet.getDeceased(pet_id);
    return pet
        ? `${pet.pet_name} is deceased; upcoming reservations can't be booked for it.`
        : null;
};

exports.getReservations = async (req, res, next) => {
    try {
        let reservations = await Reservation.getAll();
        res.status(200).send(reservations);
    } catch (error) {
        next(error);
    }
};

exports.searchReservations = async (req, res, next) => {
    try {
        const q = (req.query.q || "").trim();
        // Nothing to match on — return an empty set instead of scanning all rows.
        if (!q) return res.status(200).send([]);

        const results = await Reservation.search(q);
        res.status(200).send(results);
    } catch (error) {
        next(error);
    }
};

exports.getReservationsByPetId = async (req, res, next) => {
    try {
        let reservations = await Reservation.getByPetId(req.params.pet_id);
        res.status(200).send(reservations);
    } catch (error) {
        next(error);
    }
};

exports.createReservation = async (req, res, next) => {
    try {
        const io = req.io;
        const user = req.user;

        let data = req.body;
        moment.tz.setDefault("Asia/Beirut");
        data.start = moment(data.start).format(`YYYY-MM-DD HH:mm:ss`);
        data.end = moment(data.end).format(`YYYY-MM-DD HH:mm:ss`);

        const deceased = await deceasedPetError(data.pet_id, data.start);
        if (deceased) return res.status(400).json({ message: deceased });

        let result = await Reservation.create(data);
        let [added] = await Reservation.getById(result.insertId);

        // emit socket
        io.emit("reservationCreated", [added, user]);

        res.status(201).send(added);
    } catch (error) {
        next(error);
    }
};

exports.updateReservation = async (req, res, next) => {
    try {
        const io = req.io;
        const user = req.user;

        let data = req.body;
        moment.tz.setDefault("Asia/Beirut");
        data.start = moment(data.start).format(`YYYY-MM-DD HH:mm:ss`);
        data.end = moment(data.end).format(`YYYY-MM-DD HH:mm:ss`);

        const deceased = await deceasedPetError(data.pet_id, data.start);
        if (deceased) return res.status(400).json({ message: deceased });

        await Reservation.update(data);
        let [updated] = await Reservation.getById(data.id);

        // emit socket
        io.emit("reservationUpdated", [updated, user]);

        res.status(202).send(updated);
    } catch (error) {
        next(error);
    }
};

exports.deleteReservation = async (req, res, next) => {
    try {
        let id = req.params.id;
        const io = req.io;
        const user = req.user;

        await Reservation.delete(id);

        // emit socket
        io.emit("reservationUpdated", [id, user]);
        res.status(202).json({
            message: "Reservation has been deleted successfully!",
        });
    } catch (error) {
        next(error);
    }
};
