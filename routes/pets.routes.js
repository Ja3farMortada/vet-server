// const express = require("express");
// const router = express.Router();

// const PetsController = require("../controllers/PetsController");

// router.get("/", PetsController.getAllPets);
// router.get('/:uuid', PetsController.getByUUID)
// router.post("/search", PetsController.fetchPets);
// router.post("/", PetsController.createPet);
// router.put("/:id", PetsController.updatePet);
// router.delete('/:id', PetsController.deletePet)

// router.get("/history/:id", PetsController.fetchMedicalHistory);
// router.post("/history", PetsController.createMedicalHistory);
// router.put("/history", PetsController.updateMedicalHistory);
// router.delete("/history/:id", PetsController.deleteMedicalHistory);

// module.exports = router;

const express = require("express");
const router = express.Router();

const PetsController = require("../controllers/PetsController");
const {
    requirePermission,
    requireAdminPassword,
} = require("../middleware/permissions");

const canEditPets = requirePermission("edit_pets");

// 🧩 Specific routes FIRST
router.get("/history/:id", PetsController.fetchMedicalHistory);
router.post("/history", PetsController.createMedicalHistory);
router.put("/history", PetsController.updateMedicalHistory);
router.delete("/history/:id", PetsController.deleteMedicalHistory);

// 🐾 Other specific routes
router.post("/search", PetsController.fetchPets);
router.get("/deleted", PetsController.getDeletedPets); // before "/:uuid"
router.put("/:id/restore", canEditPets, PetsController.restorePet);
// admin + password; cannot be undone
router.put("/:id/deceased", requireAdminPassword, PetsController.markDeceased);

// 🧠 Generic parameter routes LAST
router.get("/:uuid", PetsController.getByUUID);

// 🧱 Base routes
router.get("/", PetsController.getAllPets);
router.post("/", PetsController.createPet);
router.put("/:id", PetsController.updatePet);
router.delete("/:id", canEditPets, PetsController.deletePet); // soft delete, body { delete_reason }

module.exports = router;
