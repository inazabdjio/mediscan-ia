document.addEventListener("DOMContentLoaded", async () => {
  const sessionLoader = document.getElementById("session-loader");
  const authWrapper = document.getElementById("auth-wrapper");
  const alertBox = document.getElementById("alert-box");

  const tabLogin = document.getElementById("tab-login");
  const tabRegister = document.getElementById("tab-register");
  const loginForm = document.getElementById("login-form");
  const loginEmailInput = document.getElementById("login-email");
  const loginPasswordInput = document.getElementById("login-password");
  const registerForm = document.getElementById("register-form");
  const regRole = document.getElementById("reg-role");
  const proFields = document.getElementById("pro-fields");

  const DEFAULT_ACCOUNTS = {
    ADMIN: {
      label: "Administrateur",
      email: "aminiadmin@gmail.com",
      password: "AMINI ADMIN"
    },
    PRO: {
      label: "Professionnel de la santé",
      email: "toto@gmail.com",
      password: "TOTO ANDANG"
    },
    USAGER: {
      label: "Usager",
      email: "inazabdjio@gmail.com",
      password: "inalove"
    }
  };

  function showAlert(msg, type = "error") {
    alertBox.textContent = msg;
    alertBox.className = `alert ${type}`;
  }

  function clearAlert() {
    alertBox.className = "alert";
    alertBox.textContent = "";
  }

  function showAuthScreen() {
    if (sessionLoader) sessionLoader.classList.add("hidden");
    if (authWrapper) authWrapper.classList.remove("hidden");
  }

  document.querySelectorAll("[data-fill-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const roleKey = btn.getAttribute("data-fill-role");
      const account = DEFAULT_ACCOUNTS[roleKey];
      if (!account) return;
      clearAlert();
      if (loginEmailInput) loginEmailInput.value = account.email;
      if (loginPasswordInput) loginPasswordInput.value = account.password;
      showAlert(`Identifiants ${account.label} pré-remplis.`, "success");
    });
  });

  const existingToken = getToken();
  if (existingToken) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${existingToken}` }
      });
      if (res.ok) {
        const user = await res.json();
        saveSession(existingToken, user);
        redirectByRole(user.role);
        return;
      } else {
        localStorage.removeItem(STORAGE_KEYS.TOKEN);
        localStorage.removeItem(STORAGE_KEYS.USER);
      }
    } catch {
      const cached = getStoredUser();
      if (cached && cached.role) {
        redirectByRole(cached.role);
        return;
      }
    }
  }

  showAuthScreen();

  tabLogin.addEventListener("click", () => {
    clearAlert();
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
  });

  tabRegister.addEventListener("click", () => {
    clearAlert();
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
  });

  regRole.addEventListener("change", () => {
    const isPro = regRole.value === "PROFESSIONNEL";
    proFields.classList.toggle("hidden", !isPro);
    document.getElementById("reg-ordre").required = isPro;
    document.getElementById("reg-specialite").required = isPro;
  });

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();
    const btn = document.getElementById("btn-login");
    btn.disabled = true;
    btn.textContent = "Connexion...";

    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: loginEmailInput.value.trim(),
          mot_de_passe: loginPasswordInput.value
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Identifiants incorrects.");
      saveSession(data.access_token, data.user);
      redirectByRole(data.user.role);
    } catch (err) {
      showAlert(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Se connecter";
    }
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();
    const btn = document.getElementById("btn-register");
    btn.disabled = true;
    btn.textContent = "Création...";

    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: document.getElementById("reg-nom").value.trim(),
          email: document.getElementById("reg-email").value.trim(),
          role: regRole.value,
          mot_de_passe: document.getElementById("reg-password").value,
          numero_ordre: regRole.value === "PROFESSIONNEL" ? document.getElementById("reg-ordre").value.trim() : null,
          specialite: regRole.value === "PROFESSIONNEL" ? document.getElementById("reg-specialite").value.trim() : null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Erreur d'inscription.");

      if (data.access_token) {
        saveSession(data.access_token, data.user);
        redirectByRole(data.user.role);
      } else {
        showAlert(data.message, "success");
        registerForm.reset();
        proFields.classList.add("hidden");
      }
    } catch (err) {
      showAlert(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Créer mon compte";
    }
  });
});
