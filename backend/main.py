import os
from contextlib import asynccontextmanager
from typing import Optional, List
from pydantic import BaseModel
from fastapi import FastAPI, Depends, HTTPException, status, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import engine, Base, SessionLocal, get_db
from models import (
    Utilisateur,
    Medicament,
    VoteValidation,
    HistoriqueConsultation,
    OffreAbonnement,
)
from schemas import (
    UserRegister,
    UserLogin,
    UserOut,
    AuthResponse,
    ContraintesUpdate,
    SouscriptionRequest,
    AnalyseResponse,
    HistoriqueOut,
    MedicamentCreate,
    MedicamentOut,
    EvaluationRequest,
    EvaluationResponse,
    OffreCreate,
    OffreOut,
    StatutCompteUpdate,
)
from auth_utils import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
    require_role,
)
from gemini_service import analyser_avec_gemini, AVERTISSEMENT_MEDICAL

SEUIL_VALIDATION_MEDICAMENT = 50
POINTS_PAR_VOTE = 10
POINTS_PAR_EVALUATION = 15


class StatutMedicamentAdminUpdate(BaseModel):
    statut_validation: str  # VALIDE | DEPRECIE | EN_ATTENTE_VALIDATION
    est_deprecie: Optional[bool] = None
    motif_depreciation: Optional[str] = None


class AdminCreatePayload(BaseModel):
    nom: str
    email: str
    mot_de_passe: str


def ensure_schema_compatibility():
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS traitements_en_cours TEXT;"))
        conn.execute(text("ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS formule_abonnement VARCHAR(80) DEFAULT 'FREE';"))
        conn.execute(text("ALTER TABLE historique_consultations ADD COLUMN IF NOT EXISTS verifie_admin BOOLEAN DEFAULT FALSE;"))


def seed_initial_data():
    db = SessionLocal()
    try:
        admin_email = os.getenv("ADMIN_DEFAULT_EMAIL", "admin@mediscan.cm").lower().strip()
        admin_password = os.getenv("ADMIN_DEFAULT_PASSWORD", "Admin2026!Secure")

        admin = db.query(Utilisateur).filter(Utilisateur.email == admin_email).first()
        if not admin:
            admin = Utilisateur(
                nom="Administrateur Système",
                email=admin_email,
                mot_de_passe_hash=hash_password(admin_password),
                role="ADMIN",
                statut_compte="ACTIF",
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)

        offres_defaut = [
            (
                "FREE",
                0.0,
                "Modèle IA standard rapide • Réponses essentielles sur le catalogue et questions générales.",
            ),
            (
                "AI_PRO",
                3500.0,
                "IA approfondie & prioritaire • Analyse détaillée, vérification croisée des contraintes et historique illimité.",
            ),
            (
                "AI_MAX",
                8000.0,
                "Précision maximale & raisonnement avancé • Analyse exhaustive des posologies, interactions et alertes.",
            ),
        ]
        for nom_f, tarif, desc in offres_defaut:
            if not db.query(OffreAbonnement).filter(OffreAbonnement.nom_formule == nom_f).first():
                db.add(OffreAbonnement(nom_formule=nom_f, tarif_mensuel=tarif, description=desc, actif=True))

        if db.query(Medicament).count() == 0:
            meds_defaut = [
                Medicament(
                    nom_commercial="Doliprane 500mg",
                    principe_actif="Paracétamol 500 mg",
                    posologie="Adulte : 1 à 2 comprimés toutes les 6 heures, max 6 comprimés (3 g) / 24h.",
                    effets_secondaires="Réactions allergiques rares ; risque hépatique en cas de surdosage.",
                    sans_prescription=True,
                    statut_validation="VALIDE",
                    points_validation=50,
                    nombre_votes=5,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Efferalgan 500mg",
                    principe_actif="Paracétamol 500 mg",
                    posologie="Adulte : 1 à 2 comprimés effervescents toutes les 6 heures, max 3 g / 24h.",
                    effets_secondaires="Troubles digestifs légers ; attention à la teneur en sodium.",
                    sans_prescription=True,
                    statut_validation="VALIDE",
                    points_validation=50,
                    nombre_votes=5,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Spasfon",
                    principe_actif="Phloroglucinol",
                    posologie="Adulte : 2 comprimés lors d'une crise spasmodique, max 6 comprimés / 24h.",
                    effets_secondaires="Rares réactions cutanées ; avis médical conseillé pendant la grossesse.",
                    sans_prescription=True,
                    statut_validation="VALIDE",
                    points_validation=50,
                    nombre_votes=5,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Smecta",
                    principe_actif="Diosmectite",
                    posologie="Adulte : 1 sachet dilué 3 fois par jour en cas de diarrhée aiguë.",
                    effets_secondaires="Constipation occasionnelle ou aggravation d'une constipation existante.",
                    sans_prescription=True,
                    statut_validation="VALIDE",
                    points_validation=50,
                    nombre_votes=5,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Gaviscon",
                    principe_actif="Alginate de sodium / Bicarbonate de sodium",
                    posologie="Adulte : 1 à 2 cuillères à café ou sachets après les repas et au coucher.",
                    effets_secondaires="Rares réactions allergiques ; vérifier l'apport sodé si régime strict.",
                    sans_prescription=True,
                    statut_validation="VALIDE",
                    points_validation=50,
                    nombre_votes=5,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Ibuprofène 400mg (Usage restreint)",
                    principe_actif="Ibuprofène (AINS)",
                    posologie="À utiliser uniquement sur avis médical ; dose minimale efficace sur la durée la plus courte.",
                    effets_secondaires="Risque digestif (ulcère), rénal et contre-indiqué fin de grossesse.",
                    sans_prescription=False,
                    statut_validation="DEPRECIE",
                    points_validation=20,
                    nombre_votes=2,
                    est_deprecie=True,
                    motif_depreciation="Déprécié en automédication directe : risques digestifs, rénaux et grossesse.",
                    auteur_id=admin.id,
                ),
                Medicament(
                    nom_commercial="Loratadine 10mg",
                    principe_actif="Loratadine (Antihistaminique)",
                    posologie="Adulte et enfant > 12 ans : 1 comprimé de 10 mg une fois par jour.",
                    effets_secondaires="Somnolence légère possible, sécheresse buccale, céphalées.",
                    sans_prescription=True,
                    statut_validation="EN_ATTENTE_VALIDATION",
                    points_validation=20,
                    nombre_votes=2,
                    est_deprecie=False,
                    auteur_id=admin.id,
                ),
            ]
            db.add_all(meds_defaut)

        db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema_compatibility()
    seed_initial_data()
    yield


app = FastAPI(
    title="MediScan IA - API Complète",
    version="3.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check():
    return {"status": "online", "service": "MediScan IA API v3"}


@app.post("/api/auth/bootstrap-admin", response_model=AuthResponse)
def bootstrap_default_admin(db: Session = Depends(get_db)):
    seed_initial_data()
    admin_email = os.getenv("ADMIN_DEFAULT_EMAIL", "admin@mediscan.cm").lower().strip()
    admin_user = db.query(Utilisateur).filter(Utilisateur.email == admin_email).first()

    if not admin_user or admin_user.role != "ADMIN" or admin_user.statut_compte != "ACTIF":
        raise HTTPException(status_code=404, detail="Administrateur par défaut indisponible.")

    token = create_access_token(admin_user.id, admin_user.role)
    return AuthResponse(
        access_token=token,
        user=UserOut.model_validate(admin_user),
        message="Connexion administrateur par défaut active.",
    )


@app.post("/api/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    role = payload.role.upper().strip()
    if role not in ("USAGER", "PROFESSIONNEL"):
        raise HTTPException(status_code=400, detail="Rôle invalide.")

    email_clean = payload.email.lower().strip()
    if db.query(Utilisateur).filter(Utilisateur.email == email_clean).first():
        raise HTTPException(status_code=409, detail="Un compte existe déjà avec cet email.")

    if role == "PROFESSIONNEL":
        if not payload.numero_ordre or not payload.specialite:
            raise HTTPException(status_code=400, detail="Numéro d'ordre et spécialité requis.")
        statut = "EN_ATTENTE"
    else:
        statut = "ACTIF"

    user = Utilisateur(
        nom=payload.nom.strip(),
        email=email_clean,
        mot_de_passe_hash=hash_password(payload.mot_de_passe),
        role=role,
        statut_compte=statut,
        numero_ordre=payload.numero_ordre.strip() if payload.numero_ordre else None,
        specialite=payload.specialite.strip() if payload.specialite else None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role) if statut == "ACTIF" else None
    msg = "Inscription réussie !" if statut == "ACTIF" else "Compte en attente de validation par l'administrateur."
    return AuthResponse(access_token=token, user=UserOut.model_validate(user), message=msg)


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    email_clean = payload.email.lower().strip()
    user = db.query(Utilisateur).filter(Utilisateur.email == email_clean).first()
    if not user or not verify_password(payload.mot_de_passe, user.mot_de_passe_hash):
        raise HTTPException(status_code=401, detail="Email ou mot de passe incorrect.")
    if user.statut_compte == "EN_ATTENTE":
        raise HTTPException(status_code=403, detail="Compte professionnel en attente de validation.")
    if user.statut_compte == "SUSPENDU":
        raise HTTPException(status_code=403, detail="Compte suspendu.")

    token = create_access_token(user.id, user.role)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user), message="Connexion réussie.")


@app.get("/api/auth/me", response_model=UserOut)
def get_me(current_user: Utilisateur = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@app.get("/api/catalogue", response_model=List[MedicamentOut])
def lister_catalogue(
    inclure_tous: bool = False,
    current_user: Utilisateur = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Medicament)
    if not inclure_tous and current_user.role == "USAGER":
        query = query.filter(Medicament.statut_validation.in_(["VALIDE", "DEPRECIE"]))
    meds = query.order_by(Medicament.id.asc()).all()
    return [MedicamentOut.model_validate(m) for m in meds]


@app.get("/api/abonnements/offres", response_model=List[OffreOut])
def lister_offres(
    current_user: Utilisateur = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    offres = db.query(OffreAbonnement).filter(OffreAbonnement.actif == True).order_by(OffreAbonnement.tarif_mensuel.asc()).all()
    return [OffreOut.model_validate(o) for o in offres]


@app.put("/api/usager/contraintes", response_model=UserOut)
def mettre_a_jour_contraintes(
    payload: ContraintesUpdate,
    current_user: Utilisateur = Depends(require_role("USAGER")),
    db: Session = Depends(get_db),
):
    current_user.allergies = payload.allergies
    current_user.conditions_medicales = payload.conditions_medicales
    current_user.traitements_en_cours = payload.traitements_en_cours
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@app.post("/api/usager/abonnement", response_model=UserOut)
def souscrire_abonnement(
    payload: SouscriptionRequest,
    current_user: Utilisateur = Depends(require_role("USAGER")),
    db: Session = Depends(get_db),
):
    offre = db.query(OffreAbonnement).filter(
        OffreAbonnement.nom_formule == payload.nom_formule,
        OffreAbonnement.actif == True,
    ).first()
    if not offre:
        raise HTTPException(status_code=404, detail="Offre introuvable.")

    current_user.formule_abonnement = offre.nom_formule
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@app.post("/api/usager/analyser", response_model=AnalyseResponse)
async def analyser_medicament_usager(
    question: str = Form(...),
    medicament_nom: Optional[str] = Form(default=None),
    image: Optional[UploadFile] = File(default=None),
    current_user: Utilisateur = Depends(require_role("USAGER")),
    db: Session = Depends(get_db),
):
    image_bytes = None
    image_mime = None
    if image is not None:
        image_bytes = await image.read()
        image_mime = image.content_type or "image/jpeg"

    meds_db = db.query(Medicament).all()
    catalogue_payload = [
        {
            "nom_commercial": m.nom_commercial,
            "principe_actif": m.principe_actif,
            "posologie": m.posologie,
            "effets_secondaires": m.effets_secondaires,
            "sans_prescription": m.sans_prescription,
            "statut_validation": m.statut_validation,
            "est_deprecie": m.est_deprecie,
            "motif_depreciation": m.motif_depreciation,
        }
        for m in meds_db
    ]

    try:
        med_detecte, source_info, statut_cat, niveau_alerte, reponse_ia = analyser_avec_gemini(
            question=question,
            medicament_nom=medicament_nom,
            image_bytes=image_bytes,
            image_mime_type=image_mime,
            allergies=current_user.allergies,
            conditions_medicales=current_user.conditions_medicales,
            traitements_en_cours=current_user.traitements_en_cours,
            formule_abonnement=current_user.formule_abonnement,
            catalogue_items=catalogue_payload,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erreur IA Gemini : {str(exc)}")

    historique = HistoriqueConsultation(
        utilisateur_id=current_user.id,
        medicament_detecte=med_detecte,
        question=question,
        reponse_ia=reponse_ia,
        niveau_alerte=niveau_alerte,
    )
    db.add(historique)
    db.commit()

    return AnalyseResponse(
        medicament_detecte=med_detecte,
        source_information=source_info,
        statut_catalogue=statut_cat,
        niveau_alerte=niveau_alerte,
        reponse_ia=reponse_ia,
        avertissement=AVERTISSEMENT_MEDICAL,
    )


@app.get("/api/usager/historique", response_model=List[HistoriqueOut])
def obtenir_historique_usager(
    current_user: Utilisateur = Depends(require_role("USAGER")),
    db: Session = Depends(get_db),
):
    items = (
        db.query(HistoriqueConsultation)
        .filter(HistoriqueConsultation.utilisateur_id == current_user.id)
        .order_by(HistoriqueConsultation.date_creation.desc())
        .limit(40)
        .all()
    )
    return [HistoriqueOut.model_validate(i) for i in items]


@app.post("/api/pro/medicaments", response_model=MedicamentOut, status_code=status.HTTP_201_CREATED)
def ajouter_medicament(
    payload: MedicamentCreate,
    current_user: Utilisateur = Depends(require_role("PROFESSIONNEL", "ADMIN")),
    db: Session = Depends(get_db),
):
    nom_clean = payload.nom_commercial.strip()
    existant = (
        db.query(Medicament)
        .filter(Medicament.nom_commercial.ilike(nom_clean))
        .first()
    )
    if existant:
        raise HTTPException(status_code=409, detail="Ce médicament est déjà présent dans le catalogue.")

    est_admin = current_user.role.upper() == "ADMIN"
    med = Medicament(
        nom_commercial=nom_clean,
        principe_actif=payload.principe_actif.strip(),
        posologie=payload.posologie.strip(),
        effets_secondaires=payload.effets_secondaires.strip(),
        sans_prescription=payload.sans_prescription,
        statut_validation="VALIDE" if est_admin else "EN_ATTENTE_VALIDATION",
        points_validation=50 if est_admin else 0,
        nombre_votes=5 if est_admin else 0,
        est_deprecie=False,
        auteur_id=current_user.id,
    )
    db.add(med)
    db.commit()
    db.refresh(med)
    return MedicamentOut.model_validate(med)


@app.post("/api/pro/medicaments/{med_id}/valider-pair", response_model=MedicamentOut)
def valider_medicament_pair(
    med_id: int,
    current_user: Utilisateur = Depends(require_role("PROFESSIONNEL", "ADMIN")),
    db: Session = Depends(get_db),
):
    med = db.query(Medicament).filter(Medicament.id == med_id).first()
    if not med:
        raise HTTPException(status_code=404, detail="Médicament introuvable.")
    if med.est_deprecie:
        raise HTTPException(status_code=400, detail="Médicament déprécié.")

    deja_vote = (
        db.query(VoteValidation)
        .filter(VoteValidation.medicament_id == med.id, VoteValidation.professionnel_id == current_user.id)
        .first()
    )
    if deja_vote:
        raise HTTPException(status_code=409, detail="Vous avez déjà voté pour ce médicament.")

    db.add(VoteValidation(medicament_id=med.id, professionnel_id=current_user.id, points_attribues=POINTS_PAR_VOTE))
    med.nombre_votes += 1
    med.points_validation += POINTS_PAR_VOTE
    if med.points_validation >= SEUIL_VALIDATION_MEDICAMENT:
        med.statut_validation = "VALIDE"

    current_user.points_contribution += POINTS_PAR_VOTE
    db.commit()
    db.refresh(med)
    return MedicamentOut.model_validate(med)


@app.put("/api/admin/medicaments/{med_id}/statut", response_model=MedicamentOut)
def admin_modifier_statut_medicament(
    med_id: int,
    payload: StatutMedicamentAdminUpdate,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    med = db.query(Medicament).filter(Medicament.id == med_id).first()
    if not med:
        raise HTTPException(status_code=404, detail="Médicament introuvable.")

    statut = payload.statut_validation.upper().strip()
    if statut not in ("VALIDE", "DEPRECIE", "EN_ATTENTE_VALIDATION"):
        raise HTTPException(status_code=400, detail="Statut de médicament invalide.")

    if statut == "DEPRECIE":
        med.statut_validation = "DEPRECIE"
        med.est_deprecie = True if payload.est_deprecie is None else bool(payload.est_deprecie)
        if payload.motif_depreciation:
            med.motif_depreciation = payload.motif_depreciation.strip()
        elif not med.motif_depreciation:
            med.motif_depreciation = "Déprécié par l'administrateur."
    elif statut == "VALIDE":
        med.statut_validation = "VALIDE"
        med.est_deprecie = False
        med.motif_depreciation = None
        if med.points_validation < SEUIL_VALIDATION_MEDICAMENT:
            med.points_validation = SEUIL_VALIDATION_MEDICAMENT
        if med.nombre_votes < 5:
            med.nombre_votes = 5
    else:
        med.statut_validation = "EN_ATTENTE_VALIDATION"
        med.est_deprecie = False

    db.commit()
    db.refresh(med)
    return MedicamentOut.model_validate(med)


@app.post("/api/pro/evaluer-ia", response_model=EvaluationResponse)
def evaluer_systeme_ia(
    payload: EvaluationRequest,
    current_user: Utilisateur = Depends(require_role("PROFESSIONNEL", "ADMIN")),
    db: Session = Depends(get_db),
):
    bonnes = sum(1 for item in payload.items if item.est_pertinente)
    total_trouvees = len(payload.items)
    precision = (bonnes / total_trouvees) if total_trouvees > 0 else 0.0
    rappel = (bonnes / payload.total_bonnes_reponses_existantes) if payload.total_bonnes_reponses_existantes > 0 else 0.0
    f_score = (2 * precision * rappel / (precision + rappel)) if (precision + rappel) > 0 else 0.0

    current_user.points_contribution += POINTS_PAR_EVALUATION
    db.commit()
    db.refresh(current_user)

    return EvaluationResponse(
        bonnes_reponses_trouvees=bonnes,
        ensemble_reponses_trouvees=total_trouvees,
        total_bonnes_reponses_existantes=payload.total_bonnes_reponses_existantes,
        precision=round(precision, 4),
        rappel=round(rappel, 4),
        f_score=round(f_score, 4),
        points_gagnes=POINTS_PAR_EVALUATION,
        nouveau_total_points=current_user.points_contribution,
    )


@app.post("/api/admin/administrateurs", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def admin_creer_administrateur(
    payload: AdminCreatePayload,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    email_clean = payload.email.lower().strip()
    if db.query(Utilisateur).filter(Utilisateur.email == email_clean).first():
        raise HTTPException(status_code=409, detail="Un compte existe déjà avec cet email.")

    if len(payload.mot_de_passe) < 6:
        raise HTTPException(status_code=400, detail="Le mot de passe doit contenir au moins 6 caractères.")

    nouvel_admin = Utilisateur(
        nom=payload.nom.strip(),
        email=email_clean,
        mot_de_passe_hash=hash_password(payload.mot_de_passe),
        role="ADMIN",
        statut_compte="ACTIF",
    )
    db.add(nouvel_admin)
    db.commit()
    db.refresh(nouvel_admin)
    return UserOut.model_validate(nouvel_admin)


@app.get("/api/admin/utilisateurs", response_model=List[UserOut])
def admin_lister_utilisateurs(
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    users = db.query(Utilisateur).order_by(Utilisateur.id.desc()).all()
    return [UserOut.model_validate(u) for u in users]


@app.post("/api/admin/utilisateurs/{user_id}/valider-pro", response_model=UserOut)
def admin_valider_pro(
    user_id: int,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    user = db.query(Utilisateur).filter(Utilisateur.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable.")
    user.statut_compte = "ACTIF"
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.put("/api/admin/utilisateurs/{user_id}/statut", response_model=UserOut)
def admin_modifier_statut_utilisateur(
    user_id: int,
    payload: StatutCompteUpdate,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    statut = payload.statut_compte.upper().strip()
    if statut not in ("ACTIF", "SUSPENDU"):
        raise HTTPException(status_code=400, detail="Statut invalide.")
    user = db.query(Utilisateur).filter(Utilisateur.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Action interdite sur votre propre compte.")
    user.statut_compte = statut
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.delete("/api/admin/utilisateurs/{user_id}")
def admin_supprimer_utilisateur(
    user_id: int,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    user = db.query(Utilisateur).filter(Utilisateur.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Action interdite sur votre propre compte.")
    db.query(HistoriqueConsultation).filter(HistoriqueConsultation.utilisateur_id == user.id).delete()
    db.delete(user)
    db.commit()
    return {"message": "Compte supprimé."}


@app.get("/api/admin/monitoring")
def admin_monitoring(
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    total_users = db.query(Utilisateur).count()
    pros_en_attente = db.query(Utilisateur).filter(
        Utilisateur.role == "PROFESSIONNEL", Utilisateur.statut_compte == "EN_ATTENTE"
    ).count()
    total_meds = db.query(Medicament).count()
    meds_valides = db.query(Medicament).filter(Medicament.statut_validation == "VALIDE").count()
    total_consultations = db.query(HistoriqueConsultation).count()

    consultations_recentes = (
        db.query(HistoriqueConsultation)
        .order_by(HistoriqueConsultation.date_creation.desc())
        .limit(20)
        .all()
    )

    return {
        "statistiques": {
            "total_utilisateurs": total_users,
            "pros_en_attente": pros_en_attente,
            "total_medicaments": total_meds,
            "medicaments_valides": meds_valides,
            "total_consultations_ia": total_consultations,
        },
        "consultations": [HistoriqueOut.model_validate(c) for c in consultations_recentes],
    }


@app.post("/api/admin/consultations/{hist_id}/verifier")
def admin_verifier_reponse_ia(
    hist_id: int,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    hist = db.query(HistoriqueConsultation).filter(HistoriqueConsultation.id == hist_id).first()
    if not hist:
        raise HTTPException(status_code=404, detail="Consultation introuvable.")
    hist.verifie_admin = True
    db.commit()
    return {"message": "Réponse vérifiée."}


@app.post("/api/admin/abonnements", response_model=OffreOut, status_code=status.HTTP_201_CREATED)
def admin_creer_offre_abonnement(
    payload: OffreCreate,
    current_user: Utilisateur = Depends(require_role("ADMIN")),
    db: Session = Depends(get_db),
):
    nom_clean = payload.nom_formule.strip().upper().replace(" ", "_")
    if db.query(OffreAbonnement).filter(OffreAbonnement.nom_formule == nom_clean).first():
        raise HTTPException(status_code=409, detail="Formule déjà existante.")

    offre = OffreAbonnement(
        nom_formule=nom_clean,
        tarif_mensuel=payload.tarif_mensuel,
        description=payload.description.strip(),
        actif=True,
    )
    db.add(offre)
    db.commit()
    db.refresh(offre)
    return OffreOut.model_validate(offre)

