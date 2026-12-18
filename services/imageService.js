const sharp = require("sharp");
const path = require("path");
const fs = require("fs");

const UPLOAD_DIR = path.join(__dirname, "../uploads/pet-media");

// Ensure the upload directory exists at startup
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const MAX_SIZE = 1200;

/**
 * True when the upload is already what the pipeline below would produce, so it
 * can be stored byte-for-byte: the Angular app converts pet photos to WebP
 * (max 1200 px, no metadata) before uploading — see angular-vet
 * src/app/_helpers/image-to-webp.ts — and encoding it again would only lose
 * quality. Decided from the file's own header (sharp metadata), never from
 * the mimetype the client sent.
 */
const isReadyWebp = (meta) =>
    meta.format === "webp" &&
    meta.width <= MAX_SIZE &&
    meta.height <= MAX_SIZE &&
    (meta.pages || 1) === 1 && // animated WebP still goes through sharp (first frame)
    !meta.exif && // EXIF can carry GPS location; sharp strips it
    !meta.xmp;

/**
 * Optimizes an image buffer and writes it to disk as WebP.
 *
 * Pipeline:
 *  - Already-optimized WebP (see isReadyWebp): written as is
 *  - Anything else:
 *    - Resize to max 1200×1200, preserving aspect ratio, no upscaling
 *    - Convert to WebP at quality 80
 *    - Strip all metadata (sharp default — .withMetadata() is intentionally omitted)
 *
 * @param {Buffer} buffer  Raw image bytes from multer memoryStorage
 * @param {string|number} petId  Used to build a readable filename
 * @returns {Promise<string>}  The generated filename, e.g. "pet_5_1716543210000.webp"
 */
const processImage = async (buffer, petId) => {
    const filename = `pet_${petId}_${Date.now()}.webp`;
    const outputPath = path.join(UPLOAD_DIR, filename);

    const meta = await sharp(buffer).metadata();
    if (isReadyWebp(meta)) {
        await fs.promises.writeFile(outputPath, buffer);
        return filename;
    }

    await sharp(buffer)
        .resize(MAX_SIZE, MAX_SIZE, {
            fit: "inside",          // keep aspect ratio
            withoutEnlargement: true, // never upscale
        })
        .webp({ quality: 80 })
        .toFile(outputPath);

    return filename;
};

module.exports = { processImage };
