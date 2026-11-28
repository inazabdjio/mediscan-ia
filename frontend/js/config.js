const isLocalWebDev =
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
  (window.location.port === "5500" || window.location.port === "3000" || window.location.port === "8080");

const API_BASE_URL = isLocalWebDev
  ? "http://127.0.0.1:8000"
  : "https://mediscan-ia-api.onrender.com";

const STORAGE_KEYS = {
  TOKEN: "mediscan_access_token",
  USER: "mediscan_user_profile",
  MANUAL_LOGOUT: "mediscan_manual_logout"
};

function saveSession(token, user) {
  localStorage.removeItem(STORAGE_KEYS.MANUAL_LOGOUT);
  localStorage.setItem(STORAGE_KEYS.TOKEN, token);
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
}

function getToken() {
  return localStorage.getItem(STORAGE_KEYS.TOKEN);
}

function getStoredUser() {
  const raw = localStorage.getItem(STORAGE_KEYS.USER);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function logoutUser() {
  localStorage.removeItem(STORAGE_KEYS.TOKEN);
  localStorage.removeItem(STORAGE_KEYS.USER);
  localStorage.setItem(STORAGE_KEYS.MANUAL_LOGOUT, "1");
  window.location.href = "index.html";
}

function redirectByRole(role) {
  const r = (role || "").toUpperCase();
  if (r === "ADMIN") {
    window.location.href = "admin.html";
  } else if (r === "PROFESSIONNEL") {
    window.location.href = "pro.html";
  } else {
    window.location.href = "usager.html";
  }
}
