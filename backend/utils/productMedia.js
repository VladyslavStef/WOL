const express = require("express");
const { randomUUID } = require("node:crypto");
const pool = require("../config/db");

const slots = ["image", "icon"];
const maxBytes = 4 * 1024 * 1024;
const readBody = express.raw({ type: "multipart/form-data", limit: maxBytes + 65536 });

function imageType(bytes) {
    if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
    if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
    if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
        return "image/webp";
    }
}

// Mounted after adminAuth. Existing JSON clients can still submit product fields.
function parseProduct(req, res, next) {
    if (!req.is("multipart/form-data")) return next();
    const tooLarge = () => res.status(413).json({ success: false, message: "Фото та іконка разом мають бути до 4 МБ." });
    readBody(req, res, async (error) => {
        if (error) return error.status === 413 ? tooLarge() : next(error);
        try {
            const form = await new Response(req.body, {
                headers: { "Content-Type": req.get("Content-Type") }
            }).formData();
            const data = JSON.parse(form.get("product"));
            if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
            req.productMedia = {};
            let total = 0;
            for (const slot of slots) {
                const file = form.get(slot);
                if (file === null) continue;
                total += file.size;
                if (total > maxBytes) return tooLarge();
                const bytes = Buffer.from(await file.arrayBuffer());
                const type = imageType(bytes);
                if (!type || type !== file.type) {
                    return res.status(400).json({ success: false, message: "Оберіть зображення JPG, PNG або WebP." });
                }
                const key = randomUUID();
                req.productMedia[slot] = { key, type, bytes };
                data[slot + "_url"] = "/products/media/" + key;
            }
            req.body = data;
        } catch {
            return res.status(400).json({ success: false, message: "Не вдалося прочитати дані товару або фото." });
        }
        next();
    });
}

let schemaReady;
function ensureSchema() {
    if (!schemaReady) {
        schemaReady = pool.query(`
            CREATE TABLE IF NOT EXISTS product_media (
                product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                slot TEXT NOT NULL CHECK (slot IN ('image', 'icon')),
                media_id UUID NOT NULL UNIQUE,
                mime_type TEXT NOT NULL,
                image_data BYTEA NOT NULL,
                PRIMARY KEY (product_id, slot)
            )
        `).catch(error => {
            schemaReady = null;
            throw error;
        });
    }
    return schemaReady;
}

// Save the product and its files together. Failed saves never leave orphan files.
async function saveProduct(req, sql, params) {
    const changed = slots.filter(slot => req.productMedia?.[slot] || req.body[slot + "_url"] === null);
    if (!changed.length) return pool.query(sql, params);
    await ensureSchema();
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(sql, params);
        const id = result.rows[0].id;
        for (const slot of changed) {
            const media = req.productMedia?.[slot];
            if (!media) {
                await client.query("DELETE FROM product_media WHERE product_id = $1 AND slot = $2", [id, slot]);
                continue;
            }
            await client.query(`
                INSERT INTO product_media (product_id, slot, media_id, mime_type, image_data)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (product_id, slot) DO UPDATE SET
                    media_id = EXCLUDED.media_id, mime_type = EXCLUDED.mime_type, image_data = EXCLUDED.image_data
            `, [id, slot, media.key, media.type, media.bytes]);
        }
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function getProductMedia(req, res) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(req.params.key)) return res.sendStatus(404);
    const { rows } = await pool.query(
        "SELECT mime_type, image_data FROM product_media WHERE media_id = $1", [req.params.key]
    );
    if (!rows.length) return res.sendStatus(404);
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    res.set("Cache-Control", "public, max-age=86400");
    res.type(rows[0].mime_type).send(rows[0].image_data);
}

module.exports = { parseProduct, saveProduct, getProductMedia };
