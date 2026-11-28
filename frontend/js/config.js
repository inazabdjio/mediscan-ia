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

// Réveil automatique et silencieux du backend Render dès l'ouverture de l'application
let backendWarmupPromise = null;

function wakeUpBackend() {
  if (isLocalWebDev) return Promise.resolve();

  if (!backendWarmupPromise) {
    backendWarmupPromise = fetch(`${API_BASE_URL}/health`, {
      method: "GET",
      cache: "no-store"
    })
      .then((res) => {
        if (!res.ok && res.status === 404) {
          return fetch(`${API_BASE_URL}/`, { method: "GET", cache: "no-store" });
        }
        return res;
      })
      .catch(() => null)
      .finally(() => {
        // Autorise un nouveau ping après 10 minutes d'inactivité
        setTimeout(() => {
          backendWarmupPromise = null;
        }, 10 * 60 * 1000);
      });
  }

  return backendWarmupPromise;
}

// Déclenche le réveil dès que config.js est chargé
wakeUpBackend();

// Utilitaire fetch robuste : attend le réveil et retente une fois si le serveur sortait de veille
async function fetchWithRetry(url, options = {}, retries = 1) {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (retries > 0) {
      await wakeUpBackend();
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return fetchWithRetry(url, options, retries - 1);
    }
    throw err;
  }
}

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