"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const path_1 = __importDefault(require("path"));
const shareholders_1 = __importDefault(require("./routes/shareholders"));
const clients_1 = __importDefault(require("./routes/clients"));
const investors_1 = __importDefault(require("./routes/investors"));
const upload_1 = __importDefault(require("./routes/upload"));
const health_1 = __importDefault(require("./routes/health"));
const sms_1 = __importDefault(require("./routes/sms"));
const mpesa_1 = __importDefault(require("./routes/mpesa"));
const auth_1 = __importDefault(require("./routes/auth"));
const db_1 = __importDefault(require("./routes/db"));
const app = (0, express_1.default)();
const PORT = process.env.PORT || 3001;
// Allow requests from the frontend origin (set CORS_ORIGIN in .env)
const allowedOrigin = process.env.CORS_ORIGIN || "*";
app.use((0, cors_1.default)({ origin: allowedOrigin, credentials: allowedOrigin !== "*" }));
app.use(express_1.default.json());
// Serve uploaded photos as static files
app.use("/uploads", express_1.default.static(path_1.default.resolve(__dirname, "uploads")));
// API routes
app.use("/api/health", health_1.default);
app.use("/api/shareholders", shareholders_1.default);
app.use("/api/clients", clients_1.default);
app.use("/api/investors", investors_1.default);
app.use("/api/upload", upload_1.default);
app.use("/api/sms", sms_1.default);
app.use("/api/mpesa", mpesa_1.default);
app.use("/api/auth", auth_1.default);
app.use("/api/db", db_1.default);
// JSON 404 for unknown /api/* routes (must come before the SPA catch-all)
app.use("/api", (_req, res) => {
    res.status(404).json({ success: false, error: "API endpoint not found" });
});
// Global JSON error handler — prevents Express from ever returning HTML on errors
app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(err.status || 500).json({ success: false, error: err.message || "Internal server error" });
});
// Serve React build in production (cPanel)
if (process.env.NODE_ENV === "production") {
    const dist = path_1.default.resolve(__dirname, "../dist");
    app.use(express_1.default.static(dist));
    // Only serve index.html for non-API routes
    app.get("*", (req, res) => {
        if (req.path.startsWith("/api")) {
            return res.status(404).json({ success: false, error: "API endpoint not found" });
        }
        res.sendFile(path_1.default.join(dist, "index.html"));
    });
}
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
exports.default = app;
