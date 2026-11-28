const API_BASE_URL =
  window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
    ? "http://127.0.0.1:8000"
    : "https://TON-SERVICE-RENDER.onrender.com";

const STORAGE_KEYS = {
  TOKEN: "mediscan_access_token",
  USER: "mediscan_user_profile"
};

function saveSession(token, user) {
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