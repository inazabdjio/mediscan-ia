document.addEventListener("DOMContentLoaded", async () => {
  const token = getToken();
  if (!token) {
    window.location.href = "index.html";
    return;
  }

  const alertBox = document.getElementById("pro-alert");
  function showAlert(msg, type = "error") {
    alertBox.textContent = msg;
    alertBox.className = `alert ${type}`;
  }

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      alertBox.className = "alert";
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.getAttribute("data-view");
      document.querySelectorAll("section[id^='p-view-']").forEach((sec) => {
        sec.classList.toggle("hidden", sec.id !== target);
      });
      if (target === "p-view-catalogue") chargerMeds();
    });
  });

  async function chargerProfil() {
    const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      logoutUser();
      return;
    }
    const user = await res.json();
    if (user.role !== "PROFESSIONNEL" && user.role !== "ADMIN") {
      redirectByRole(user.role);
      return;
    }
    saveSession(token, user);
    document.getElementById("p-nom").textContent = user.nom;
    document.getElementById("p-specialite").textContent = `${user.specialite || "Santé"} • Ordre : ${user.numero_ordre || "-"}`;
    document.getElementById("p-points").textContent = `${user.points_contribution} points de contribution`;
  }

  document.getElementById("add-med-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE_URL}/api/pro/medicaments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        nom_commercial: document.getElementById("m-nom").value.trim(),
        principe_actif: document.getElementById("m-principe").value.trim(),
        posologie: document.getElementById("m-posologie").value.trim(),
        effets_secondaires: document.getElementById("m-effets").value.trim(),
        sans_prescription: document.getElementById("m-prescription").value === "true"
      })
    });
    const data = await res.json();
    if (!res.ok) {
      showAlert(data.detail || "Erreur d'ajout.");
      return;
    }
    showAlert(`Médicament "${data.nom_commercial}" ajouté en attente de validation.`, "success");
    e.target.reset();
  });

  async function chargerMeds() {
    const res = await fetch(`${API_BASE_URL}/api/catalogue?inclure_tous=true`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const meds = await res.json();
    document.getElementById("pro-meds-grid").innerHTML = meds
      .map((m) => {
        let badge = "badge-warn";
        if (m.statut_validation === "VALIDE") badge = "badge-ok";
        if (m.statut_validation === "DEPRECIE") badge = "badge-alert";
        return `
          <div class="med-card">
            <div>
              <span class="badge ${badge}">${m.statut_validation}</span>
              <div style="font-weight:700;">${m.nom_commercial}</div>
              <div style="font-size:0.8rem;color:var(--muted)">${m.principe_actif} • Score : ${m.points_validation}/50</div>
              <div style="font-size:0.82rem;margin-top:6px;">${m.posologie}</div>
            </div>
            <div class="row-actions">
              ${!m.est_deprecie ? `<button type="button" class="btn-secondary" onclick="voter(${m.id})">Valider (+10 pts)</button>` : ""}
              ${!m.est_deprecie ? `<button type="button" class="btn-danger" onclick="deprecier(${m.id})">Déprécier</button>` : ""}
            </div>
          </div>
        `;
      })
      .join("");
  }

  window.voter = async (id) => {
    const res = await fetch(`${API_BASE_URL}/api/pro/medicaments/${id}/valider-pair`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!res.ok) {
      showAlert(data.detail || "Erreur vote.");
      return;
    }
    showAlert(`Vote enregistré pour ${data.nom_commercial}.`, "success");
    await chargerProfil();
    await chargerMeds();
  };

  window.deprecier = async (id) => {
    const motif = prompt("Motif de dépréciation :");
    if (!motif) return;
    const res = await fetch(`${API_BASE_URL}/api/pro/medicaments/${id}/deprecier`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ motif })
    });
    const data = await res.json();
    if (!res.ok) {
      showAlert(data.detail || "Erreur.");
      return;
    }
    showAlert(`${data.nom_commercial} déclaré déprécié.`, "success");
    await chargerProfil();
    await chargerMeds();
  };

  document.getElementById("btn-eval").addEventListener("click", async () => {
    const res = await fetch(`${API_BASE_URL}/api/pro/evaluer-ia`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        items: [
          {
            question: document.getElementById("eval-q").value.trim(),
            reponse_attendue: document.getElementById("eval-ref").value.trim(),
            reponse_generee: document.getElementById("eval-ia").value.trim(),
            est_pertinente: document.getElementById("eval-ok").value === "true"
          }
        ],
        total_bonnes_reponses_existantes: parseInt(document.getElementById("eval-total").value, 10) || 1
      })
    });
    const data = await res.json();
    const box = document.getElementById("eval-res");
    box.innerHTML = `
      <div class="result-panel">
        <div><strong>Précision :</strong> ${data.precision}</div>
        <div><strong>Rappel :</strong> ${data.rappel}</div>
        <div><strong>F-Score :</strong> ${data.f_score}</div>
        <div style="margin-top:6px;">+${data.points_gagnes} pts (Total : ${data.nouveau_total_points} pts)</div>
      </div>
    `;
    box.classList.remove("hidden");
    await chargerProfil();
  });

  await chargerProfil();
});