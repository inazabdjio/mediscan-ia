document.addEventListener("DOMContentLoaded", async () => {
  if ("serviceWorker" in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        await reg.unregister();
      }
    } catch {
      // Ignore
    }
  }

  const token = typeof getToken === "function" ? getToken() : localStorage.getItem("token");
  if (!token) {
    window.location.href = "index.html";
    return;
  }

  const requester = typeof fetchWithRetry === "function"
    ? (url, opts, retries = 1, timeoutMs = 20000) => fetchWithRetry(url, opts, retries, timeoutMs)
    : (url, opts) => fetch(url, opts);

  let catalogueCache = [];
  let plansCache = [];
  let currentPlan = "FREE";
  let planEnCoursPaiement = null;
  let modeActuel = "NOM"; // "NOM" | "SCAN"
  let cameraStream = null;
  let scanFrameId = null;
  let barcodeDetector = null;

  if ("BarcodeDetector" in window) {
    try {
      barcodeDetector = new window.BarcodeDetector({
        formats: ["qr_code", "ean_13", "ean_8", "code_128", "data_matrix"]
      });
    } catch {
      barcodeDetector = null;
    }
  }

  const alertBox = document.getElementById("usager-alert");

  const modeNomBtn = document.getElementById("mode-nom-btn");
  const modeScanBtn = document.getElementById("mode-scan-btn");

  const boxNom = document.getElementById("box-option-nom");
  const boxScan = document.getElementById("box-option-scan");

  const nomInput = document.getElementById("med-nom-input");
  const questionInput = document.getElementById("med-question-input");

  const videoEl = document.getElementById("camera-video");
  const qrFrameEl = document.getElementById("qr-frame");
  const camPlaceholder = document.getElementById("camera-placeholder");
  const btnStartQr = document.getElementById("btn-start-qr");
  const btnStopQr = document.getElementById("btn-stop-qr");
  const qrCanvas = document.getElementById("qr-canvas");
  const scanProgressBox = document.getElementById("scan-progress-box");
  const qrResultBanner = document.getElementById("qr-result-banner");
  const qrDetectedName = document.getElementById("qr-detected-name");

  const btnAnalyser = document.getElementById("btn-analyser");
  const iaProgressBox = document.getElementById("ia-progress-box");

  const paiementModal = document.getElementById("paiement-modal");
  const payPlanNom = document.getElementById("pay-plan-nom");
  const payPlanMontant = document.getElementById("pay-plan-montant");
  const payMethode = document.getElementById("pay-methode");
  const payTelephone = document.getElementById("pay-telephone");
  const payTelephoneLabel = document.getElementById("pay-telephone-label");
  const payOperateurHint = document.getElementById("pay-operateur-hint");
  const payErrorBox = document.getElementById("pay-error-box");
  const payProcessing = document.getElementById("pay-processing");
  const btnAnnulerPaiement = document.getElementById("btn-annuler-paiement");
  const btnConfirmerPaiement = document.getElementById("btn-confirmer-paiement");

  function showAlert(msg, type = "error") {
    alertBox.textContent = msg;
    alertBox.className = `alert ${type}`;
  }

  function clearAlert() {
    alertBox.className = "alert";
    alertBox.textContent = "";
  }

  function showPayError(msg) {
    if (!payErrorBox) return;
    payErrorBox.textContent = msg;
    payErrorBox.className = "alert error";
    payErrorBox.classList.remove("hidden");
  }

  function clearPayError() {
    if (!payErrorBox) return;
    payErrorBox.textContent = "";
    payErrorBox.className = "alert hidden";
    payErrorBox.classList.add("hidden");
  }

  function setScanProgress(active) {
    scanProgressBox.classList.toggle("hidden", !active);
  }

  function setIaProgress(active) {
    iaProgressBox.classList.toggle("hidden", !active);
  }

  function nettoyerTexteAffichage(txt) {
    return String(txt || "")
      .replace(/```[a-z]*\n?/gi, "")
      .replace(/```/g, "")
      .replace(/#{1,6}\s*/g, "")
      .replace(/\*\*/g, "")
      .trim();
  }

  function normaliserNumeroMobileFcfa(saisie) {
    return String(saisie || "").replace(/\D/g, "");
  }

  function detecterOperateurMobileFcfa(digitsBruts) {
    if (!/^\d{7,15}$/.test(digitsBruts)) return null;

    const candidats = [digitsBruts];
    if (digitsBruts.length > 9) {
      candidats.push(digitsBruts.slice(3));
    }
    if (digitsBruts.length > 10) {
      candidats.push(digitsBruts.slice(4));
    }

    for (const num of candidats) {
      if (!/^\d{7,11}$/.test(num)) continue;
      const p2 = num.slice(0, 2);
      const p3 = Number(num.slice(0, 3));

      if (p2 === "67" || (p3 >= 650 && p3 <= 654) || (p3 >= 680 && p3 <= 683)) {
        return "MTN";
      }
      if (p2 === "69" || (p3 >= 655 && p3 <= 659) || (p3 >= 684 && p3 <= 689)) {
        return "ORANGE";
      }
    }

    for (const num of candidats) {
      if (!/^\d{8,11}$/.test(num)) continue;
      const p2 = num.slice(0, 2);
      if (p2 === "05" || p2 === "04" || p2 === "24" || p2 === "54" || p2 === "55" || p2 === "56") {
        return "MTN";
      }
      if (p2 === "07" || p2 === "08" || p2 === "09" || p2 === "77" || p2 === "78" || p2 === "70" || p2 === "76") {
        return "ORANGE";
      }
    }

    return null;
  }

  function estCarteBancaireValide(digits) {
    if (!/^\d{13,19}$/.test(digits)) return false;
    let somme = 0;
    let doubler = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let chiffre = Number(digits[i]);
      if (doubler) {
        chiffre *= 2;
        if (chiffre > 9) chiffre -= 9;
      }
      somme += chiffre;
      doubler = !doubler;
    }
    return somme % 10 === 0;
  }

  function mettreAJourLibelleChampPaiement() {
    if (!payMethode || !payTelephone || !payTelephoneLabel) return;
    const mode = payMethode.value;
    if (mode === "MTN_MOMO") {
      payTelephoneLabel.textContent = "Numéro MTN Mobile Money";
      payTelephone.placeholder = "Ex: 670123456 ou +2250501020304";
      if (payOperateurHint) {
        payOperateurHint.textContent = "Numéro MTN Mobile Money (zone FCFA, avec ou sans indicatif pays).";
      }
    } else if (mode === "ORANGE_MONEY") {
      payTelephoneLabel.textContent = "Numéro Orange Money";
      payTelephone.placeholder = "Ex: 690123456 ou +221770123456";
      if (payOperateurHint) {
        payOperateurHint.textContent = "Numéro Orange Money (zone FCFA, avec ou sans indicatif pays).";
      }
    } else {
      payTelephoneLabel.textContent = "Numéro de carte bancaire (13 à 19 chiffres)";
      payTelephone.placeholder = "Ex: 4532015112830366";
      if (payOperateurHint) {
        payOperateurHint.textContent = "Saisissez un numéro de carte bancaire valide.";
      }
    }
  }

  if (payMethode) {
    payMethode.addEventListener("change", () => {
      clearPayError();
      if (payTelephone) payTelephone.value = "";
      mettreAJourLibelleChampPaiement();
      if (payTelephone) payTelephone.focus();
    });
  }

  if (payTelephone) {
    payTelephone.addEventListener("input", () => {
      clearPayError();
    });
  }

  function stopQrScanner() {
    if (scanFrameId) {
      cancelAnimationFrame(scanFrameId);
      scanFrameId = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    videoEl.srcObject = null;
    videoEl.classList.add("hidden");
    qrFrameEl.classList.add("hidden");
    camPlaceholder.classList.remove("hidden");
    btnStopQr.disabled = true;
    setScanProgress(false);
  }

  function setMode(newMode) {
    clearAlert();
    modeActuel = newMode;

    modeNomBtn.classList.toggle("active", newMode === "NOM");
    modeScanBtn.classList.toggle("active", newMode === "SCAN");

    boxNom.classList.toggle("hidden", newMode !== "NOM");
    boxScan.classList.toggle("hidden", newMode !== "SCAN");

    if (newMode !== "SCAN") {
      stopQrScanner();
    }
  }

  modeNomBtn.addEventListener("click", () => setMode("NOM"));
  modeScanBtn.addEventListener("click", () => setMode("SCAN"));

  function extraireNomMedicamentDepuisCode(valeurBrute) {
    const texte = (valeurBrute || "").trim();
    if (!texte) return "";

    try {
      const obj = JSON.parse(texte);
      if (obj.medicament || obj.nom || obj.name) {
        return String(obj.medicament || obj.nom || obj.name).trim();
      }
    } catch {
      // Pas du JSON
    }

    if (texte.includes("|")) {
      return texte.split("|")[0].trim();
    }
    if (texte.includes(";")) {
      return texte.split(";")[0].trim();
    }

    const matchCatalogue = catalogueCache.find(
      (m) =>
        m.nom_commercial.toLowerCase().includes(texte.toLowerCase()) ||
        texte.toLowerCase().includes(m.nom_commercial.toLowerCase())
    );
    if (matchCatalogue) {
      return matchCatalogue.nom_commercial;
    }

    return texte;
  }

  async function detecterCodeSurFrame() {
    if (!cameraStream || videoEl.readyState < 2) {
      scanFrameId = requestAnimationFrame(detecterCodeSurFrame);
      return;
    }

    let codeLu = null;

    if (barcodeDetector) {
      try {
        const codes = await barcodeDetector.detect(videoEl);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          codeLu = codes[0].rawValue;
        }
      } catch {
        // Fallback jsQR
      }
    }

    if (!codeLu && typeof jsQR === "function") {
      const w = videoEl.videoWidth;
      const h = videoEl.videoHeight;
      if (w && h) {
        qrCanvas.width = w;
        qrCanvas.height = h;
        const ctx = qrCanvas.getContext("2d");
        ctx.drawImage(videoEl, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const qr = jsQR(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
        if (qr && qr.data) {
          codeLu = qr.data;
        }
      }
    }

    if (codeLu) {
      const nomTrouve = extraireNomMedicamentDepuisCode(codeLu);
      nomInput.value = nomTrouve;
      qrDetectedName.textContent = nomTrouve;
      qrResultBanner.classList.remove("hidden");
      stopQrScanner();
      showAlert(`QR code scanné : "${nomTrouve}". Posez maintenant votre question à Gemini.`, "success");
      questionInput.focus();
      return;
    }

    scanFrameId = requestAnimationFrame(detecterCodeSurFrame);
  }

  btnStartQr.addEventListener("click", async () => {
    clearAlert();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showAlert("Caméra indisponible dans ce contexte. Utilisez localhost / HTTPS ou le mode '1. Par nom'.");
      return;
    }
    try {
      stopQrScanner();
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
      videoEl.srcObject = cameraStream;
      videoEl.classList.remove("hidden");
      qrFrameEl.classList.remove("hidden");
      camPlaceholder.classList.add("hidden");
      btnStopQr.disabled = false;
      setScanProgress(true);
      scanFrameId = requestAnimationFrame(detecterCodeSurFrame);
    } catch (err) {
      setScanProgress(false);
      showAlert(`Impossible d'ouvrir la caméra : ${err.message}`);
    }
  });

  btnStopQr.addEventListener("click", () => {
    stopQrScanner();
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      clearAlert();
      stopQrScanner();
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.getAttribute("data-view");
      document.querySelectorAll("section[id^='view-']").forEach((sec) => {
        sec.classList.toggle("hidden", sec.id !== target);
      });
      if (target === "view-catalogue") chargerCatalogue();
      if (target === "view-abonnements") {
        chargerPlans();
        chargerHistorique();
      }
    });
  });

  function configurerSwitchAdmin(user) {
    const switcher = document.getElementById("admin-role-switcher");
    if (!switcher) return;

    if (user.role !== "ADMINISTRATEUR" && user.role !== "ADMIN") {
      switcher.classList.add("hidden");
      return;
    }
    switcher.classList.remove("hidden");
    document.getElementById("admin-context-label").textContent = "Vue : Usager";

    document.getElementById("switch-to-usager").addEventListener("click", () => {
      stopQrScanner();
      document.getElementById("switch-to-usager").classList.add("active");
      document.getElementById("switch-to-pro").classList.remove("active");
      document.getElementById("switch-to-admin").classList.remove("active");
      document.getElementById("admin-context-label").textContent = "Vue : Usager";
    });

    document.getElementById("switch-to-pro").addEventListener("click", () => {
      stopQrScanner();
      showAlert("La gestion des professionnels se fait dans l'Espace Admin.", "success");
    });

    document.getElementById("switch-to-admin").addEventListener("click", () => {
      stopQrScanner();
      window.location.href = "admin.html";
    });
  }

  async function chargerCatalogueSilencieux() {
    try {
      const res = await requester(`${API_BASE_URL}/api/catalogue`, {
        headers: { Authorization: `Bearer ${token}` }
      }, 1, 20000);
      if (res.ok) {
        catalogueCache = await res.json();
      }
    } catch {
      // Ignore en arrière-plan
    }
  }

  async function chargerProfil() {
    try {
      const res = await requester(`${API_BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      }, 1, 20000);
      if (!res.ok) {
        logoutUser();
        return;
      }
      const user = await res.json();

      if (user.role !== "USAGER" && user.role !== "ADMINISTRATEUR" && user.role !== "ADMIN") {
        redirectByRole(user.role);
        return;
      }

      saveSession(token, user);
      configurerSwitchAdmin(user);

      currentPlan = user.formule_abonnement || "FREE";
      document.getElementById("u-nom").textContent = user.nom;
      document.getElementById("u-email").textContent = user.email;
      document.getElementById("u-plan-badge").textContent =
        user.role === "ADMINISTRATEUR" || user.role === "ADMIN"
          ? `Rôle : ADMIN • Plan : ${currentPlan}`
          : `Plan IA : ${currentPlan}`;
      document.getElementById("c-allergies").value = user.allergies || "";
      document.getElementById("c-conditions").value = user.conditions_medicales || "";
      document.getElementById("c-traitements").value = user.traitements_en_cours || "";
    } catch (err) {
      showAlert(err && err.message ? err.message : "Impossible de charger le profil.");
    }
  }

  btnAnalyser.addEventListener("click", async () => {
    clearAlert();
    stopQrScanner();

    const nom = nomInput.value.trim();
    const question = questionInput.value.trim();

    if (!nom && !question) {
      showAlert("Saisissez ou scannez le nom du médicament et/ou votre question.");
      return;
    }

    btnAnalyser.disabled = true;
    btnAnalyser.textContent = "Analyse en cours...";
    setIaProgress(true);
    const box = document.getElementById("ia-result-box");
    box.classList.add("hidden");

    const fd = new FormData();
    if (nom) {
      fd.append("medicament_nom", nom);
    }
    fd.append(
      "question",
      question || "Donne des informations claires sur ce médicament (posologie, effets secondaires, précautions)."
    );

    try {
      const res = await requester(
        `${API_BASE_URL}/api/usager/analyser`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: fd
        },
        1,
        55000
      );

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (!res.ok) {
        throw new Error((data && data.detail) || `Erreur serveur (${res.status}).`);
      }

      let alertBadge = "badge-info";
      if (data.niveau_alerte === "ALERTE") alertBadge = "badge-alert";
      else if (data.niveau_alerte === "ATTENTION") alertBadge = "badge-warn";

      box.innerHTML = `
        <div class="result-panel">
          <div>
            <span class="badge ${alertBadge}">Alerte : ${data.niveau_alerte}</span>
            <span class="badge badge-ok">Statut : ${data.statut_catalogue}</span>
            <span class="badge badge-info">Source : ${data.source_information}</span>
          </div>
          <div><strong>Médicament :</strong> ${data.medicament_detecte || nom || "Non précisé"}</div>
          <div style="margin-top:10px;white-space:pre-line;">${nettoyerTexteAffichage(data.reponse_ia)}</div>
          <div style="margin-top:12px;font-size:0.78rem;color:var(--muted);">${data.avertissement}</div>
        </div>
      `;
      box.classList.remove("hidden");
    } catch (err) {
      const message = err && err.message ? err.message : "Erreur de connexion au serveur.";
      showAlert(
        message === "Failed to fetch"
          ? "Connexion réseau interrompue. Vérifiez votre accès internet et réessayez."
          : message
      );
    } finally {
      setIaProgress(false);
      btnAnalyser.disabled = false;
      btnAnalyser.textContent = "Poser la question à Gemini";
    }
  });

  function renderCatalogue(list) {
    const grid = document.getElementById("catalogue-grid");
    if (!list.length) {
      grid.innerHTML = "<p>Aucun médicament trouvé.</p>";
      return;
    }
    grid.innerHTML = list
      .map((m) => {
        let bClass = "badge-ok";
        if (m.est_deprecie || m.statut_validation === "DEPRECIE") bClass = "badge-alert";
        else if (m.statut_validation !== "VALIDE") bClass = "badge-warn";
        return `
          <div class="med-card">
            <div>
              <span class="badge ${bClass}">${m.statut_validation}</span>
              <div style="font-weight:700;font-size:0.98rem;">${m.nom_commercial}</div>
              <div style="font-size:0.8rem;color:var(--muted);margin-bottom:6px;">${m.principe_actif}</div>
              <div style="font-size:0.83rem;"><strong>Posologie :</strong> ${m.posologie}</div>
              <div style="font-size:0.83rem;margin-top:4px;"><strong>Effets secondaires :</strong> ${m.effets_secondaires}</div>
            </div>
            <button type="button" class="btn-secondary" onclick="poserQuestionSur('${m.nom_commercial.replace(/'/g, "\\'")}')">
              Poser une question à Gemini
            </button>
          </div>
        `;
      })
      .join("");
  }

  window.poserQuestionSur = (nomMed) => {
    setMode("NOM");
    nomInput.value = nomMed;
    document.querySelector('[data-view="view-assistant"]').click();
    questionInput.focus();
  };

  async function chargerCatalogue() {
    try {
      const res = await requester(`${API_BASE_URL}/api/catalogue`, {
        headers: { Authorization: `Bearer ${token}` }
      }, 1, 20000);
      if (!res.ok) throw new Error("Impossible de charger le catalogue.");
      catalogueCache = await res.json();
      renderCatalogue(catalogueCache);
    } catch (err) {
      showAlert(err && err.message ? err.message : "Erreur de chargement du catalogue.");
    }
  }

  document.getElementById("search-catalogue").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase().trim();
    const filtered = catalogueCache.filter(
      (m) => m.nom_commercial.toLowerCase().includes(q) || m.principe_actif.toLowerCase().includes(q)
    );
    renderCatalogue(filtered);
  });

  document.getElementById("contraintes-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await requester(`${API_BASE_URL}/api/usager/contraintes`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          allergies: document.getElementById("c-allergies").value.trim() || null,
          conditions_medicales: document.getElementById("c-conditions").value.trim() || null,
          traitements_en_cours: document.getElementById("c-traitements").value.trim() || null
        })
      }, 1, 20000);
      const data = await res.json();
      if (!res.ok) {
        showAlert(data.detail || "Erreur.");
        return;
      }
      saveSession(token, data);
      showAlert("Contraintes enregistrées.", "success");
    } catch (err) {
      showAlert(err && err.message ? err.message : "Erreur lors de l'enregistrement des contraintes.");
    }
  });

  async function chargerPlans() {
    try {
      const res = await requester(`${API_BASE_URL}/api/abonnements/offres`, {
        headers: { Authorization: `Bearer ${token}` }
      }, 1, 20000);
      if (!res.ok) throw new Error("Impossible de charger les offres.");
      const plans = await res.json();
      plansCache = Array.isArray(plans) ? plans : [];
      document.getElementById("plans-grid").innerHTML = plansCache
        .map((p) => {
          const active = p.nom_formule === currentPlan;
          const estPayant = Number(p.tarif_mensuel || 0) > 0;
          const libelleBouton = active
            ? "Plan actuel"
            : estPayant
              ? `Souscrire (${p.tarif_mensuel} FCFA)`
              : "Activer";
          return `
            <div class="plan-card ${active ? "active-plan" : ""}">
              <div>
                <span class="badge ${active ? "badge-ok" : "badge-info"}">${active ? "ACTIF" : "PLAN IA"}</span>
                <div style="font-weight:700;font-size:1.05rem;">${p.nom_formule}</div>
                <div class="plan-price">${!estPayant ? "Gratuit" : `${p.tarif_mensuel} FCFA/mois`}</div>
                <p style="font-size:0.84rem;color:var(--muted);margin-top:8px;">${p.description}</p>
              </div>
              <button type="button" class="btn-primary" onclick="choisirPlan('${p.nom_formule}')">
                ${libelleBouton}
              </button>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      showAlert(err && err.message ? err.message : "Erreur lors du chargement des plans.");
    }
  }

  function fermerModalPaiement() {
    planEnCoursPaiement = null;
    clearPayError();
    if (paiementModal) paiementModal.classList.add("hidden");
    if (payProcessing) payProcessing.classList.add("hidden");
    if (btnConfirmerPaiement) {
      btnConfirmerPaiement.disabled = false;
      btnConfirmerPaiement.textContent = "Confirmer le paiement";
    }
  }

  async function activerPlanEnBase(nomFormule, recapPaiement = "") {
    try {
      const res = await requester(`${API_BASE_URL}/api/usager/abonnement`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ nom_formule: nomFormule })
      }, 1, 20000);
      const user = await res.json();
      if (!res.ok) {
        showAlert(user.detail || "Erreur lors de l'activation du plan.");
        return;
      }
      saveSession(token, user);
      currentPlan = user.formule_abonnement;
      document.getElementById("u-plan-badge").textContent = `Plan IA : ${currentPlan}`;
      showAlert(
        recapPaiement
          ? `Paiement confirmé (${recapPaiement}) • Plan ${currentPlan} activé.`
          : `Plan ${currentPlan} activé.`,
        "success"
      );
      await chargerPlans();
    } catch (err) {
      showAlert(err && err.message ? err.message : "Erreur lors de l'activation du plan.");
    }
  }

  window.choisirPlan = async (nomFormule) => {
    clearAlert();
    if (nomFormule === currentPlan) {
      showAlert(`Le plan ${nomFormule} est déjà actif.`, "success");
      return;
    }

    const planObj = plansCache.find((p) => p.nom_formule === nomFormule);
    const tarif = Number(planObj?.tarif_mensuel || 0);

    if (tarif > 0 && paiementModal) {
      planEnCoursPaiement = planObj;
      payPlanNom.textContent = planObj.nom_formule;
      payPlanMontant.textContent = `${tarif} FCFA/mois`;
      if (payTelephone) payTelephone.value = "";
      clearPayError();
      mettreAJourLibelleChampPaiement();
      payProcessing.classList.add("hidden");
      paiementModal.classList.remove("hidden");
      if (payTelephone) payTelephone.focus();
      return;
    }

    await activerPlanEnBase(nomFormule);
  };

  if (btnAnnulerPaiement) {
    btnAnnulerPaiement.addEventListener("click", () => {
      fermerModalPaiement();
      showAlert("Opération annulée.", "success");
    });
  }

  if (btnConfirmerPaiement) {
    btnConfirmerPaiement.addEventListener("click", async () => {
      if (!planEnCoursPaiement) return;
      clearPayError();

      const mode = payMethode?.value || "MTN_MOMO";
      const brut = (payTelephone?.value || "").trim();

      if (!brut) {
        showPayError("Veuillez entrer un numéro valide avant de continuer.");
        if (payTelephone) payTelephone.focus();
        return;
      }

      let resumeOperateur = "";
      if (mode === "MTN_MOMO" || mode === "ORANGE_MONEY") {
        const digits = normaliserNumeroMobileFcfa(brut);
        const operateurDetecte = detecterOperateurMobileFcfa(digits);
        const attendu = mode === "MTN_MOMO" ? "MTN" : "ORANGE";

        if (!operateurDetecte) {
          showPayError("Veuillez entrer un numéro mobile valide (zone FCFA, avec ou sans indicatif pays).");
          if (payTelephone) payTelephone.focus();
          return;
        }
        if (operateurDetecte !== attendu) {
          showPayError(
            `Veuillez entrer un numéro ${attendu === "MTN" ? "MTN" : "Orange"} valide (ce numéro appartient à ${operateurDetecte}).`
          );
          if (payTelephone) payTelephone.focus();
          return;
        }
        resumeOperateur = `${attendu} • ${digits}`;
      } else {
        const carteDigits = brut.replace(/\D/g, "");
        if (!estCarteBancaireValide(carteDigits)) {
          showPayError("Veuillez entrer un numéro de carte bancaire valide (13 à 19 chiffres).");
          if (payTelephone) payTelephone.focus();
          return;
        }
        resumeOperateur = `Carte •••• ${carteDigits.slice(-4)}`;
      }

      btnConfirmerPaiement.disabled = true;
      btnConfirmerPaiement.textContent = "Validation...";
      payProcessing.classList.remove("hidden");

      await new Promise((resolve) => setTimeout(resolve, 900));

      const nomPlan = planEnCoursPaiement.nom_formule;
      fermerModalPaiement();
      await activerPlanEnBase(nomPlan, resumeOperateur);
    });
  }

  async function chargerHistorique() {
    const box = document.getElementById("historique-list");
    try {
      const res = await requester(`${API_BASE_URL}/api/usager/historique`, {
        headers: { Authorization: `Bearer ${token}` }
      }, 1, 20000);
      if (!res.ok) throw new Error("Impossible de charger l'historique.");
      const items = await res.json();
      box.innerHTML = items.length
        ? items
            .map(
              (i) => `
              <div class="med-card" style="margin-bottom:10px;">
                <div style="font-size:0.75rem;color:var(--muted)">${new Date(i.date_creation).toLocaleString("fr-FR")} • ${i.medicament_detecte || "Général"}</div>
                <div><strong>Question :</strong> ${nettoyerTexteAffichage(i.question)}</div>
                <div style="margin-top:4px;white-space:pre-line;">${nettoyerTexteAffichage(i.reponse_ia)}</div>
              </div>
            `
            )
            .join("")
        : "<p style='color:var(--muted)'>Aucune consultation enregistrée.</p>";
    } catch (err) {
      box.innerHTML = `<p style='color:var(--muted)'>${err && err.message ? err.message : "Erreur de chargement."}</p>`;
    }
  }

  await chargerProfil();
  await chargerCatalogueSilencieux();
});