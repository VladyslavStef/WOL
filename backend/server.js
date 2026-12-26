require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const bookingRoutes = require("./routes/bookingRoutes");
const { initialiseGallerySchema } = require("./utils/gallerySchema");

const app = express();
const PORT = process.env.PORT || 3000;
const frontend = path.resolve(__dirname, "../frontend");

app.set("trust proxy", 1);

// Роздача фронтенду (для локального запуску)
app.use("/frontend", express.static(frontend));
app.use(express.static(frontend));

app.get(["/", "/main.html"], (req, res) => {
    res.sendFile(path.join(frontend, "HTML", "main.html"));
});
app.get("/catalogue.html", (req, res) => {
    res.sendFile(path.join(frontend, "HTML", "catalogue.html"));
});
app.get("/admin.html", (req, res) => {
    res.sendFile(path.join(frontend, "admin", "admin.html"));
});

app.use(helmet());

const corsOrigin = process.env.FRONTEND_ORIGIN
    ? process.env.FRONTEND_ORIGIN.split(",").map((origin) => origin.trim())
    : true;
app.use(cors({ origin: corsOrigin }));

app.use(express.json());

app.get("/api/health", (req, res) => {
    res.json({ success: true, message: "Wonder of Lavender backend працює" });
});

const galleryReady = initialiseGallerySchema()
    .then(() => console.log("Галерея готова до роботи"))
    .catch((error) => console.error("Помилка ініціалізації галереї:", error.message));

app.use("/booking", bookingRoutes);
app.use("/products", require("./routes/productRoutes"));
app.use("/categories", require("./routes/categoryRoutes"));
app.use("/orders", require("./routes/orderRoutes"));
app.use("/auth", require("./routes/authRoutes"));
app.use("/settings", require("./routes/settingsRoutes"));
app.use("/gallery", async (req, res, next) => {
    await galleryReady;
    next();
}, require("./routes/galleryRoutes"));

app.use((req, res) => {
    res.status(404).json({ success: false, message: "Маршрут не знайдено" });
});

app.use((err, req, res, next) => {
    console.error("Необроблена помилка сервера:", err);
    res.status(err.status || 500).json({
        success: false,
        message: "Внутрішня помилка сервера. Спробуйте пізніше."
    });
});

app.listen(PORT, () => {
    console.log(`Server started on port ${PORT}`);
});
