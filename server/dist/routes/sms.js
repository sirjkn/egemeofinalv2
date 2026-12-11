"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const router = (0, express_1.Router)();
router.post("/balance", async (req, res) => {
    const { apiKey, username } = req.body;
    if (!apiKey || !username) {
        return res.status(400).json({ success: false, error: "Africa's Talking username and API key are required" });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
        const atRes = await fetch(`https://api.africastalking.com/version1/user?username=${encodeURIComponent(username)}`, { headers: { Accept: "application/json", apiKey }, signal: controller.signal });
        if (!atRes.ok) {
            return res.status(502).json({
                success: false,
                error: `Africa's Talking balance request failed (HTTP ${atRes.status}). Check the username and API key.`,
            });
        }
        let data;
        try {
            data = await atRes.json();
        }
        catch {
            return res.status(502).json({ success: false, error: "Africa's Talking returned an invalid balance response." });
        }
        const balance = data.UserData?.balance;
        if ((typeof balance !== "string" && typeof balance !== "number") || !String(balance).trim()) {
            return res.status(502).json({ success: false, error: "Africa's Talking did not return an account balance." });
        }
        return res.json({ success: true, balance: String(balance) });
    }
    catch (err) {
        const error = err instanceof Error && err.name === "AbortError"
            ? "Africa's Talking balance request timed out."
            : "Could not connect to Africa's Talking to check the balance.";
        return res.status(502).json({ success: false, error });
    }
    finally {
        clearTimeout(timeout);
    }
});
router.post("/send", async (req, res) => {
    const body = req.body;
    const { provider, to, message } = body;
    if (!to || !message) {
        return res.status(400).json({ success: false, error: "Missing to or message" });
    }
    const phone = to.replace(/^\+?0/, "254").replace(/^\+/, "");
    try {
        if (provider === "africastalking") {
            const cfg = body.africastalking;
            if (!cfg?.apiKey || !cfg?.username) {
                return res.status(400).json({ success: false, error: "Africa's Talking apiKey and username are required" });
            }
            const atRes = await fetch("https://api.africastalking.com/version1/messaging", {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    Accept: "application/json",
                    apiKey: cfg.apiKey,
                },
                body: new URLSearchParams({
                    username: cfg.username,
                    to: `+${phone}`,
                    message,
                    ...(cfg.senderId ? { from: cfg.senderId } : {}),
                }).toString(),
            });
            const text = await atRes.text();
            if (!atRes.ok)
                throw new Error(`Africa's Talking error: ${atRes.status} ${text}`);
            return res.json({ success: true, response: text });
        }
        if (provider === "oramobile") {
            const cfg = body.oramobile;
            if (!cfg?.apiKey) {
                return res.status(400).json({ success: false, error: "OramaMobile apiKey is required" });
            }
            const url = cfg.apiUrl || "https://sms.oramobile.co.ke/api/sms";
            const orRes = await fetch(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${cfg.apiKey}`,
                },
                body: JSON.stringify({ to: phone, message, from: cfg.senderId || "EgemeoArdhi" }),
            });
            const text = await orRes.text();
            if (!orRes.ok)
                throw new Error(`OramaMobile error: ${orRes.status} ${text}`);
            return res.json({ success: true, response: text });
        }
        return res.status(400).json({ success: false, error: "Unknown provider" });
    }
    catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});
exports.default = router;
