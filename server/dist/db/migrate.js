"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const connection_1 = __importDefault(require("./connection"));
const MIGRATIONS_DIR = path_1.default.resolve(__dirname, "migrations");
async function run() {
    const client = await connection_1.default.connect();
    try {
        // Track which migrations have been applied
        await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename  VARCHAR(200) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        const applied = new Set((await client.query("SELECT filename FROM _migrations")).rows.map((r) => r.filename));
        const files = fs_1.default.readdirSync(MIGRATIONS_DIR)
            .filter((f) => f.endsWith(".sql"))
            .sort();
        for (const file of files) {
            if (applied.has(file)) {
                console.log(`  skip  ${file}`);
                continue;
            }
            const sql = fs_1.default.readFileSync(path_1.default.join(MIGRATIONS_DIR, file), "utf8");
            await client.query("BEGIN");
            await client.query(sql);
            await client.query("INSERT INTO _migrations (filename) VALUES ($1)", [file]);
            await client.query("COMMIT");
            console.log(`  apply ${file}`);
        }
        console.log("Migrations complete.");
    }
    catch (err) {
        await client.query("ROLLBACK");
        console.error("Migration failed:", err);
        process.exit(1);
    }
    finally {
        client.release();
        await connection_1.default.end();
    }
}
run();
