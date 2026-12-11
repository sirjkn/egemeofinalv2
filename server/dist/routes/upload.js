"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const crypto_1 = __importDefault(require("crypto"));
const router = (0, express_1.Router)();
// Ensure uploads directory exists
const UPLOADS_DIR = path_1.default.resolve(__dirname, "../uploads");
if (!fs_1.default.existsSync(UPLOADS_DIR))
    fs_1.default.mkdirSync(UPLOADS_DIR, { recursive: true });
const storage = multer_1.default.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
        const ext = path_1.default.extname(file.originalname).toLowerCase() || ".jpg";
        const name = crypto_1.default.randomBytes(16).toString("hex") + ext;
        cb(null, name);
    },
});
const upload = (0, multer_1.default)({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
    fileFilter: (_req, file, cb) => {
        if (file.mimetype.startsWith("image/"))
            cb(null, true);
        else
            cb(new Error("Only image files are allowed"));
    },
});
// POST /api/upload  →  { success: true, url: "/uploads/abc123.jpg" }
router.post("/", (req, res) => {
    upload.single("photo")(req, res, (err) => {
        if (err) {
            return res.status(400).json({ success: false, error: err.message || "Upload failed" });
        }
        if (!req.file) {
            return res.status(400).json({ success: false, error: "No file uploaded" });
        }
        res.json({ success: true, url: `/uploads/${req.file.filename}` });
    });
});
exports.default = router;
