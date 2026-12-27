// ========================================
// API HELPERS
// ========================================
// Єдине місце, звідки фронтенд ходить у бекенд.
// Підключати ПІСЛЯ config.js.

const apiRequest = async function (path, options = {}) {
  let response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(options.headers || {}),
      },
    });
  } catch (networkError) {
    // FIX (Етап 10): справжній мережевий збій (сервер недоступний, немає
    // інтернету) — fetch() кидає технічну помилку на кшталт "Failed to
    // fetch". Технічний текст лишається розробнику через console.error;
    // покупцю показуємо лише прапорець isNetworkError — саме його читає
    // toUserFriendlyErrorMessage() (user-message.js), щоб підставити
    // зрозумілий текст замість "Failed to fetch".
    console.error("Мережева помилка запиту до API:", path, networkError);

    const friendlyError = new Error("Немає з'єднання з сервером. Перевірте інтернет і спробуйте ще раз.");
    friendlyError.isNetworkError = true;
    throw friendlyError;
  }

  let data = null;

  try {
    data = await response.json();
  } catch (error) {
    // сервер міг повернути порожнє тіло (напр. 500 без json) — не валимо все
  }

  if (!response.ok) {
    const message =
      (data && data.message) || `Помилка сервера (${response.status})`;

    const error = new Error(message);

    // FIX (catalog_enabled): переносимо додаткові поля відповіді
    // (наприклад, { catalogClosed: true } від POST /orders, коли бекенд
    // відхиляє замовлення через глобально вимкнений каталог) на сам
    // об'єкт помилки — щоб виклики (basket.js) могли розрізнити "каталог
    // закрито" від звичайної помилки без парсингу тексту повідомлення.
    if (data && typeof data === "object") {
      Object.assign(error, data);
    }

    throw error;
  }

  // Only uploaded product assets are served from the API domain.
  if (path === "/products" || path === "/products/admin" || path === "/categories") {
    const items = Array.isArray(data?.data) ? data.data : [];
    for (const item of items) {
      for (const product of item.products || [item]) {
        for (const field of ["image", "icon"]) {
          if (product[field]?.startsWith("/products/media/")) {
            product[field] = new URL(product[field], API_BASE_URL || window.location.origin).href;
          }
        }
      }
    }
  }
  return data;
};

// ----------------------------
// PUBLIC: ПРОДУКТИ
// ----------------------------

const fetchAllProducts = function () {
  return apiRequest("/products", { method: "GET" });
};

const fetchCategoriesCatalogue = function () {
  return apiRequest("/categories", { method: "GET" });
};

const fetchAllCategories = function () {
  return apiRequest("/categories", { method: "GET" });
};

const fetchGalleryPhotos = function () {
  return apiRequest("/gallery", { method: "GET" });
};

// ----------------------------
// PUBLIC: СТАН КАТАЛОГУ
// ----------------------------

const fetchCatalogStatus = function () {
  return apiRequest("/settings/catalog-status", { method: "GET" });
};

// ----------------------------
// PUBLIC: ЗАМОВЛЕННЯ / БРОНЮВАННЯ
// ----------------------------

const createOrder = function (payload) {
  return apiRequest("/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
};

const createBooking = function (payload) {
  return apiRequest("/booking", {
    method: "POST",
    body: JSON.stringify(payload),
  });
};

const fetchBusyDates = function (productId) {
  return apiRequest(`/booking/busy-dates?product_id=${productId}`, {
    method: "GET",
  });
};

// ----------------------------
// ADMIN: АВТОРИЗАЦІЯ
// ----------------------------

const ADMIN_TOKEN_KEY = "wol_admin_token";

const adminLogin = function (name, password) {
  return apiRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify({ name, password }),
  });
};

const getAdminToken = function () {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
};

const setAdminToken = function (token) {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
};

const clearAdminToken = function () {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
};

const isAdminLoggedIn = function () {
  return Boolean(getAdminToken());
};

// ----------------------------
// ADMIN: ЗАХИЩЕНІ ЗАПИТИ
// ----------------------------

const adminRequest = function (path, options = {}) {
  const token = getAdminToken();

  return apiRequest(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
};

const adminGetOrders = function () {
  return adminRequest("/orders/admin", { method: "GET" });
};

const adminUpdateOrderStatus = function (orderId, statusPayload) {
  return adminRequest(`/orders/admin/${orderId}`, {
    method: "PUT",
    body: JSON.stringify(statusPayload),
  });
};

const productRequestBody = function (payload, files) {
  if (!files?.image && !files?.icon) return JSON.stringify(payload);
  const body = new FormData();
  body.append("product", JSON.stringify(payload));
  if (files.image) body.append("image", files.image);
  if (files.icon) body.append("icon", files.icon);
  return body;
};

const adminCreateProduct = function (payload, files) {
  return adminRequest("/products", {
    method: "POST",
    body: productRequestBody(payload, files),
  });
};

const adminUpdateProduct = function (productId, payload, files) {
  return adminRequest(`/products/${productId}`, {
    method: "PUT",
    body: productRequestBody(payload, files),
  });
};

const adminDeleteProduct = function (productId) {
  return adminRequest(`/products/${productId}`, { method: "DELETE" });
};

// ----------------------------
// ADMIN: ГАЛЕРЕЯ
// ----------------------------

const adminGetGalleryPhotos = function () {
  return adminRequest("/gallery", { method: "GET" });
};

const adminUploadGalleryPhoto = function (file) {
  return adminRequest("/gallery", {
    method: "POST",
    headers: {
      // apiRequest normally sends JSON. Here we deliberately replace it with
      // the real image MIME type so Express can read the binary file.
      "Content-Type": file.type,
      "X-File-Name": encodeURIComponent(file.name)
    },
    body: file
  });
};

const adminDeleteGalleryPhoto = function (photoId) {
  return adminRequest(`/gallery/${photoId}`, { method: "DELETE" });
};

// ----------------------------
// ADMIN: КАТЕГОРІЇ
// ----------------------------

const adminGetCategories = function () {
  return adminRequest("/categories/admin", { method: "GET" });
};

const adminCreateCategory = function (payload) {
  return adminRequest("/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
};

const adminUpdateCategory = function (categoryId, payload) {
  return adminRequest(`/categories/${categoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
};

const adminDeleteCategory = function (categoryId) {
  return adminRequest(`/categories/${categoryId}`, { method: "DELETE" });
};

// ----------------------------
// ADMIN: БРОНЮВАННЯ
// ----------------------------

const adminGetBookings = function () {
  return adminRequest("/booking/admin", { method: "GET" });
};

const adminDeleteBooking = function (bookingId) {
  return adminRequest(`/booking/admin/${bookingId}`, { method: "DELETE" });
};

const adminGetProducts = function () {
  return adminRequest("/products/admin", { method: "GET" });
};

// ----------------------------
// ADMIN: СТАН КАТАЛОГУ
// ----------------------------

const adminGetCatalogStatus = function () {
  return apiRequest("/settings/catalog-status", { method: "GET" });
};

const adminUpdateCatalogStatus = function (catalogEnabled) {
  return adminRequest("/settings/catalog-status", {
    method: "PUT",
    body: JSON.stringify({ catalog_enabled: catalogEnabled }),
  });
};
