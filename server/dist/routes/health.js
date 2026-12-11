"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const connection_1 = __importDefault(require("../db/connection"));
const router = (0, express_1.Router)();
router.get("/", async (_req, res) => {
    try {
        await connection_1.default.query("SELECT 1");
        res.json({ success: true, db: "connected" });
    }
    catch (err) {
        res.status(503).json({ success: false, db: "disconnected", error: err.message });
    }
});
exports.default = router;
