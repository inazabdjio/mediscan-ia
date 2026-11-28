from datetime import datetime
from sqlalchemy import Column, Integer, String, Boolean, DateTime, Text, Float, ForeignKey, UniqueConstraint
from database import Base

class Utilisateur(Base):
    __tablename__ = "utilisateurs"

    id = Column(Integer, primary_key=True, index=True)
    nom = Column(String(120), nullable=False)
    email = Column(String(180), unique=True, index=True, nullable=False)
    mot_de_passe_hash = Column(String(255), nullable=False)
    role = Column(String(30), nullable=False, default="USAGER")  # USAGER | PROFESSIONNEL | ADMIN
    statut_compte = Column(String(30), nullable=False, default="ACTIF")  # ACTIF | EN_ATTENTE | SUSPENDU

    # Professionnel de santé
    numero_ordre = Column(String(80), nullable=True)
    specialite = Column(String(120), nullable=True)
    points_contribution = Column(Integer, default=0, nullable=False)

    # Usager (contraintes médicales & abonnement)
    allergies = Column(Text, nullable=True)
    conditions_medicales = Column(Text, nullable=True)
    traitements_en_cours = Column(Text, nullable=True)
    formule_abonnement = Column(String(80), default="GRATUIT", nullable=False)

    date_creation = Column(DateTime, default=datetime.utcnow, nullable=False)

class Medicament(Base):
    __tablename__ = "medicaments"

    id = Column(Integer, primary_key=True, index=True)
    nom_commercial = Column(String(160), nullable=False, index=True)
    principe_actif = Column(String(160), nullable=False)
    posologie = Column(Text, nullable=False)
    effets_secondaires = Column(Text, nullable=False)
    sans_prescription = Column(Boolean, default=True, nullable=False)

    # Workflow validation par pairs (5 pairs / seuil points)
    statut_validation = Column(String(30), default="EN_ATTENTE_VALIDATION", nullable=False)  # EN_ATTENTE_VALIDATION | VALIDE | DEPRECIE
    points_validation = Column(Integer, default=0, nullable=False)
    nombre_votes = Column(Integer, default=0, nullable=False)
    est_deprecie = Column(Boolean, default=False, nullable=False)
    motif_depreciation = Column(Text, nullable=True)

    auteur_id = Column(Integer, ForeignKey("utilisateurs.id"), nullable=False)
    date_creation = Column(DateTime, default=datetime.utcnow, nullable=False)

class VoteValidation(Base):
    __tablename__ = "votes_validation"
    __table_args__ = (UniqueConstraint("medicament_id", "professionnel_id", name="uq_vote_med_pro"),)

    id = Column(Integer, primary_key=True, index=True)
    medicament_id = Column(Integer, ForeignKey("medicaments.id"), nullable=False)
    professionnel_id = Column(Integer, ForeignKey("utilisateurs.id"), nullable=False)
    points_attribues = Column(Integer, default=10, nullable=False)
    date_vote = Column(DateTime, default=datetime.utcnow, nullable=False)

class HistoriqueConsultation(Base):
    __tablename__ = "historique_consultations"

    id = Column(Integer, primary_key=True, index=True)
    utilisateur_id = Column(Integer, ForeignKey("utilisateurs.id"), nullable=False, index=True)
    medicament_detecte = Column(String(180), nullable=True)
    question = Column(Text, nullable=False)
    reponse_ia = Column(Text, nullable=False)
    niveau_alerte = Column(String(20), nullable=False, default="INFO")  # INFO | ATTENTION | ALERTE
    verifie_admin = Column(Boolean, default=False, nullable=False)
    date_creation = Column(DateTime, default=datetime.utcnow, nullable=False)

class OffreAbonnement(Base):
    __tablename__ = "offres_abonnement"

    id = Column(Integer, primary_key=True, index=True)
    nom_formule = Column(String(100), unique=True, nullable=False)
    tarif_mensuel = Column(Float, default=0.0, nullable=False)
    description = Column(Text, nullable=False)
    actif = Column(Boolean, default=True, nullable=False)