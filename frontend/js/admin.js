document.addEventListener("DOMContentLoaded", async () => {
  const baseUrl = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://localhost:8000";

  function lireToken() {
    if (typeof getToken === "function") {
      const t = getToken();
      if (t) return t;
    }
    return (
      localStorage.getItem("token") ||
      localStorage.getItem("access_token") ||
      sessionStorage.getItem("token") ||
      ""
    );
  }

  const token = lireToken();
  const alertBox = document.getElementById("admin-alert");
  let currentAdminId = null;
  let allUsersCache = [];
  let catalogueAdminCache = [];

  function showAlert(msg, type = "error") {
    alertBox.textContent = msg;
    alertBox.className = `alert ${type}`;
  }

  function clearAlert() {
    alertBox.className = "alert";
    alertBox.textContent = "";
  }

  function estAdminRole(role) {
    return role === "ADMIN" || role === "ADMINISTRATEUR";
  }

  function lireStatutCompte(u) {
    return String(u.statut_compte || "ACTIF");
  }

  function estMedicamentValideActif(m) {
    const statut = String(m.statut_validation || "").toUpperCase();
    const estDeprecie = Boolean(m.est_deprecie) || statut === "DEPRECIE";
    return statut === "VALIDE" && !estDeprecie;
  }

  if (!token) {
    showAlert("Aucun jeton de session trouvé. Connectez-vous d'abord sur index.html.");
    document.getElementById("audit-list").innerHTML = "<p style='color:var(--muted)'>Non connecté.</p>";
    return;
  }

  const headers = { Authorization: `Bearer ${token}` };

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      clearAlert();
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const target = btn.getAttribute("data-view");
      document.querySelectorAll("section[id^='view-']").forEach((sec) => {
        sec.classList.toggle("hidden", sec.id !== target);
      });

      if (target === "view-monitoring") chargerMonitoring();
      if (target === "view-admin-catalogue") chargerCatalogueAdmin();
      if (target === "view-utilisateurs") chargerUtilisateurs();
      if (target === "view-admin-plans") chargerPlansAdmin();
    });
  });

  async function chargerProfil() {
    try {
      const res = await fetch(`${baseUrl}/api/auth/me`, { headers });
      if (!res.ok) return;
      const user = await res.json();
      currentAdminId = user.id;
      if (user.nom) document.getElementById("a-nom").textContent = user.nom;
      if (user.email) document.getElementById("a-email").textContent = user.email;
    } catch {
      // Ne bloque pas la page
    }
  }

  function mettreAJourCompteursUtilisateurs(users) {
    if (!Array.isArray(users)) return;
    document.getElementById("st-users").textContent = users.length;
    const prosEnAttente = users.filter(
      (u) => u.role === "PROFESSIONNEL" && lireStatutCompte(u) === "EN_ATTENTE"
    ).length;
    document.getElementById("st-pros").textContent = prosEnAttente;
  }

  function mettreAJourCompteurMedicaments(meds) {
    if (!Array.isArray(meds)) return;
    const valides = meds.filter(estMedicamentValideActif).length;
    document.getElementById("st-meds").textContent = `${valides}/${meds.length}`;
  }

  async function chargerStats() {
    try {
      const [uRes, mRes, monRes] = await Promise.all([
        fetch(`${baseUrl}/api/admin/utilisateurs`, { headers }),
        fetch(`${baseUrl}/api/catalogue?inclure_tous=true`, { headers }),
        fetch(`${baseUrl}/api/admin/monitoring`, { headers })
      ]);

      if (uRes.ok) {
        const users = await uRes.json();
        if (Array.isArray(users)) {
          allUsersCache = users;
          mettreAJourCompteursUtilisateurs(users);
        }
      }

      if (mRes.ok) {
        const meds = await mRes.json();
        if (Array.isArray(meds)) {
          catalogueAdminCache = meds;
          mettreAJourCompteurMedicaments(meds);
        }
      }

      if (monRes.ok) {
        const mon = await monRes.json();
        const liste = Array.isArray(mon)
          ? mon
          : Array.isArray(mon.consultations)
            ? mon.consultations
            : [];
        document.getElementById("st-consults").textContent =
          mon.statistiques?.total_consultations_ia ?? mon.total_consultations ?? liste.length;
      }
    } catch {
      // Garde l'affichage existant
    }
  }

  async function chargerMonitoring() {
    const box = document.getElementById("audit-list");
    try {
      const res = await fetch(`${baseUrl}/api/admin/monitoring`, { headers });
      if (!res.ok) {
        box.innerHTML = `<p style="color:var(--danger);">Erreur ${res.status} lors du chargement du monitoring.</p>`;
        return;
      }
      const mon = await res.json();
      const items = Array.isArray(mon)
        ? mon
        : Array.isArray(mon.consultations)
          ? mon.consultations
          : [];

      document.getElementById("st-consults").textContent =
        mon.statistiques?.total_consultations_ia ?? mon.total_consultations ?? items.length;

      if (!items.length) {
        box.innerHTML = "<p style='color:var(--muted)'>Aucune réponse IA à auditer.</p>";
        return;
      }

      box.innerHTML = items
        .map((i) => {
          const verifiee = Boolean(i.verifie_admin ?? i.est_verifiee);
          return `
            <div class="med-card" style="margin-bottom:12px;">
              <div>
                <span class="badge ${verifiee ? "badge-ok" : "badge-warn"}">${verifiee ? "VÉRIFIÉE" : "À AUDIT"}</span>
                <span class="badge badge-info">${i.medicament_detecte || "Général"}</span>
                <span class="badge badge-info">${i.niveau_alerte || "INFO"}</span>
                <div style="margin-top:6px;"><strong>Question :</strong> ${i.question || ""}</div>
                <div style="margin-top:6px;white-space:pre-line;">${i.reponse_ia || ""}</div>
              </div>
              ${
                !verifiee
                  ? `<button type="button" class="btn-secondary" onclick="marquerVerifiee(${i.id})">Marquer vérifiée</button>`
                  : ""
              }
            </div>
          `;
        })
        .join("");
    } catch (err) {
      box.innerHTML = `<p style="color:var(--danger);">Erreur : ${err.message}</p>`;
    }
  }

  window.marquerVerifiee = async (histId) => {
    clearAlert();
    const res = await fetch(`${baseUrl}/api/admin/consultations/${histId}/verifier`, {
      method: "POST",
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showAlert(err.detail || "Erreur lors de la vérification.");
      return;
    }
    showAlert("Consultation marquée comme vérifiée.", "success");
    await chargerMonitoring();
    await chargerStats();
  };

  function renderCatalogueAdmin(meds) {
    const box = document.getElementById("admin-catalogue-list");
    if (!Array.isArray(meds) || !meds.length) {
      box.innerHTML = "<p style='color:var(--muted)'>Aucun médicament.</p>";
      return;
    }

    box.innerHTML = meds
      .map((m) => {
        const statut = String(m.statut_validation || "EN_ATTENTE_VALIDATION").toUpperCase();
        const estDeprecie = Boolean(m.est_deprecie) || statut === "DEPRECIE";

        let bClass = "badge-warn";
        let labelStatut = statut;
        if (estDeprecie) {
          bClass = "badge-alert";
          labelStatut = "DEPRECIE";
        } else if (statut === "VALIDE") {
          bClass = "badge-ok";
          labelStatut = "VALIDE";
        }

        return `
          <div class="med-card">
            <div>
              <span class="badge ${bClass}">${labelStatut}</span>
              <span class="badge badge-info">${m.points_validation ?? 0} pts • ${m.nombre_votes ?? 0} votes</span>
              <div style="font-weight:700;font-size:0.98rem;">${m.nom_commercial}</div>
              <div style="font-size:0.82rem;color:var(--muted);">${m.principe_actif}</div>
              <div style="font-size:0.83rem;margin-top:6px;"><strong>Posologie :</strong> ${m.posologie}</div>
            </div>
            <div class="row-actions">
              <button type="button" class="btn-primary" style="width:auto;" onclick="validerMedAdmin(${m.id}, 'VALIDE')">Valider</button>
              <button type="button" class="btn-danger" onclick="validerMedAdmin(${m.id}, 'DEPRECIE')">Déprécier</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  async function chargerCatalogueAdmin() {
    const box = document.getElementById("admin-catalogue-list");
    try {
      const res = await fetch(`${baseUrl}/api/catalogue?inclure_tous=true`, { headers });
      if (!res.ok) {
        box.innerHTML = `<p style="color:var(--danger);">Erreur ${res.status} lors du chargement du catalogue.</p>`;
        return;
      }
      const meds = await res.json();
      catalogueAdminCache = Array.isArray(meds) ? meds : [];
      mettreAJourCompteurMedicaments(catalogueAdminCache);
      renderCatalogueAdmin(catalogueAdminCache);
    } catch (err) {
      box.innerHTML = `<p style="color:var(--danger);">Erreur : ${err.message}</p>`;
    }
  }

  window.validerMedAdmin = async (medId, statutCible) => {
    clearAlert();
    const estDeprecieCible = statutCible === "DEPRECIE";

    const res = await fetch(`${baseUrl}/api/admin/medicaments/${medId}/statut`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({
        statut_validation: statutCible,
        est_deprecie: estDeprecieCible
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showAlert(data.detail || `Erreur (${res.status}) lors de la mise à jour du médicament.`);
      return;
    }

    catalogueAdminCache = catalogueAdminCache.map((m) =>
      m.id === medId ? { ...m, ...data } : m
    );

    mettreAJourCompteurMedicaments(catalogueAdminCache);
    renderCatalogueAdmin(catalogueAdminCache);
    showAlert(
      statutCible === "VALIDE"
        ? "Médicament validé et compteur mis à jour."
        : "Médicament déprécié et compteur mis à jour.",
      "success"
    );
  };

  function renderPros(users) {
    const box = document.getElementById("pros-pending-list");
    const pros = users.filter((u) => u.role === "PROFESSIONNEL");
    if (!pros.length) {
      box.innerHTML = "<p style='color:var(--muted)'>Aucun compte professionnel enregistré.</p>";
      return;
    }
    box.innerHTML = pros
      .map((p) => {
        const statut = lireStatutCompte(p);
        const badgeClass =
          statut === "ACTIF"
            ? "badge-ok"
            : statut === "SUSPENDU"
              ? "badge-alert"
              : "badge-warn";
        return `
          <div class="med-card" style="margin-bottom:10px;">
            <div>
              <span class="badge ${badgeClass}">${statut}</span>
              ${p.specialite ? `<span class="badge badge-info">${p.specialite}</span>` : ""}
              ${p.numero_ordre ? `<span class="badge badge-info">Ordre : ${p.numero_ordre}</span>` : ""}
              <div style="font-weight:700;">${p.nom}</div>
              <div style="font-size:0.82rem;color:var(--muted);">${p.email} • ${p.points_contribution ?? 0} pts</div>
            </div>
            <div class="row-actions">
              <button type="button" class="btn-primary" style="width:auto;" onclick="validerPro(${p.id})">Valider Pro</button>
              <button type="button" class="btn-danger" onclick="modifierStatutCompte(${p.id}, 'SUSPENDU')">Suspendre</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderUsers(users) {
    const box = document.getElementById("users-list");
    if (!users.length) {
      box.innerHTML = "<p style='color:var(--muted)'>Aucun profil trouvé.</p>";
      return;
    }
    box.innerHTML = users
      .map((u) => {
        const isSelf = u.id === currentAdminId;
        const statut = lireStatutCompte(u);
        const roleBadge = estAdminRole(u.role)
          ? "badge-alert"
          : u.role === "PROFESSIONNEL"
            ? "badge-info"
            : "badge-ok";
        const statutBadge =
          statut === "ACTIF" ? "badge-ok" : statut === "SUSPENDU" ? "badge-alert" : "badge-warn";

        return `
          <div class="med-card" style="margin-bottom:10px;">
            <div>
              <span class="badge ${roleBadge}">${u.role}</span>
              <span class="badge ${statutBadge}">${statut}</span>
              ${
                u.role === "USAGER"
                  ? `<span class="badge badge-info">${u.formule_abonnement || "FREE"}</span>`
                  : ""
              }
              <div style="font-weight:700;font-size:0.96rem;">${u.nom}</div>
              <div style="font-size:0.82rem;color:var(--muted);">${u.email}</div>
            </div>
            <div class="row-actions">
              ${
                !isSelf
                  ? `<button type="button" class="btn-danger" onclick="supprimerProfil(${u.id}, '${String(u.nom).replace(/'/g, "\\'")}')">Supprimer</button>`
                  : `<span style="font-size:0.78rem;color:var(--muted);">Compte actif</span>`
              }
            </div>
          </div>
        `;
      })
      .join("");
  }

  async function chargerUtilisateurs() {
    try {
      const res = await fetch(`${baseUrl}/api/admin/utilisateurs`, { headers });
      if (!res.ok) {
        document.getElementById("pros-pending-list").innerHTML =
          `<p style="color:var(--danger);">Erreur ${res.status} lors du chargement des utilisateurs.</p>`;
        document.getElementById("users-list").innerHTML = "";
        return;
      }
      const data = await res.json();
      allUsersCache = Array.isArray(data) ? data : [];
      mettreAJourCompteursUtilisateurs(allUsersCache);
      renderPros(allUsersCache);
      renderUsers(allUsersCache);
    } catch (err) {
      document.getElementById("pros-pending-list").innerHTML =
        `<p style="color:var(--danger);">Erreur : ${err.message}</p>`;
    }
  }

  document.getElementById("search-users").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase().trim();
    const filtered = allUsersCache.filter(
      (u) =>
        String(u.nom || "").toLowerCase().includes(q) ||
        String(u.email || "").toLowerCase().includes(q) ||
        String(u.role || "").toLowerCase().includes(q) ||
        String(u.statut_compte || "").toLowerCase().includes(q)
    );
    renderUsers(filtered);
  });

  window.validerPro = async (userId) => {
    clearAlert();
    const res = await fetch(`${baseUrl}/api/admin/utilisateurs/${userId}/valider-pro`, {
      method: "POST",
      headers
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showAlert(data.detail || "Erreur lors de la validation du professionnel.");
      return;
    }

    allUsersCache = allUsersCache.map((u) => {
      if (u.id !== userId) return u;
      return {
        ...u,
        ...(typeof data === "object" && data !== null ? data : {}),
        statut_compte: data.statut_compte || "ACTIF"
      };
    });

    mettreAJourCompteursUtilisateurs(allUsersCache);
    renderPros(allUsersCache);
    renderUsers(allUsersCache);
    showAlert("Compte professionnel validé (ACTIF).", "success");
    await chargerUtilisateurs();
  };

  window.modifierStatutCompte = async (userId, nouveauStatut) => {
    clearAlert();
    const res = await fetch(`${baseUrl}/api/admin/utilisateurs/${userId}/statut`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ statut_compte: nouveauStatut })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showAlert(data.detail || "Erreur lors du changement de statut.");
      return;
    }

    showAlert(`Statut mis à jour : ${nouveauStatut}.`, "success");
    await chargerUtilisateurs();
  };

  window.supprimerProfil = async (userId, nomUser) => {
    clearAlert();
    if (!window.confirm(`Supprimer définitivement le profil de "${nomUser}" ?`)) return;

    const res = await fetch(`${baseUrl}/api/admin/utilisateurs/${userId}`, {
      method: "DELETE",
      headers
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showAlert(data.detail || "Impossible de supprimer ce profil.");
      return;
    }
    showAlert(`Profil "${nomUser}" supprimé.`, "success");
    await chargerUtilisateurs();
  };

  async function chargerPlansAdmin() {
    const box = document.getElementById("admin-plans-list");
    try {
      const res = await fetch(`${baseUrl}/api/abonnements/offres`, { headers });
      if (!res.ok) {
        box.innerHTML = `<p style="color:var(--danger);">Erreur ${res.status} lors du chargement des plans.</p>`;
        return;
      }
      const plans = await res.json();
      if (!Array.isArray(plans) || !plans.length) {
        box.innerHTML = "<p style='color:var(--muted)'>Aucun plan trouvé.</p>";
        return;
      }
      box.innerHTML = plans
        .map(
          (p) => `
          <div class="plan-card">
            <div>
              <span class="badge badge-info">${p.nom_formule}</span>
              <div class="plan-price">${p.tarif_mensuel === 0 ? "Gratuit" : `${p.tarif_mensuel} FCFA/mois`}</div>
              <p style="font-size:0.84rem;color:var(--muted);margin-top:8px;">${p.description}</p>
            </div>
          </div>
        `
        )
        .join("");
    } catch (err) {
      box.innerHTML = `<p style="color:var(--danger);">Erreur : ${err.message}</p>`;
    }
  }

  await chargerProfil();
  await chargerStats();
  await chargerMonitoring();
});