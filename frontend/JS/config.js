// Єдине місце, де прописана адреса бекенду.
//
// FIX (BLOCKER 2): на localhost/127.0.0.1 автоматично використовується
// dev-адреса бекенду — локальна розробка через Live Server не зламана.
// На реальному домені — ОБОВ'ЯЗКОВО постав сюди реальний домен бекенда
// (або "" якщо фронтенд і бекенд на одному домені — тоді запити підуть
// відносними шляхами через той самий origin).
const isLocalDev = ["localhost", "127.0.0.1"].includes(
  window.location.hostname,
);

const API_BASE_URL = isLocalDev
  ? "http://localhost:3000"
  : "https://wol-backend-five.vercel.app";
