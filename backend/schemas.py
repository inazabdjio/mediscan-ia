from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr, Field

class UserRegister(BaseModel):
    nom: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    mot_de_passe: str = Field(..., min_length=6)
    role: str = Field(default="USAGER")
    numero_ordre: Optional[str] = None
    specialite: Optional[str] = None

class UserLogin(BaseModel):
    email: EmailStr
    mot_de_passe: str

class UserOut(BaseModel):
    id: int
    nom: str
    email: str
    role: str
    statut_compte: str
    numero_ordre: Optional[str] = None
    specialite: Optional[str] = None
    points_contribution: int = 0
    allergies: Optional[str] = None
    conditions_medicales: Optional[str] = None
    traitements_en_cours: Optional[str] = None
    formule_abonnement: str = "FREE"

    class Config:
        from_attributes = True

class AuthResponse(BaseModel):
    access_token: Optional[str] = None
    token_type: str = "bearer"
    user: UserOut
    message: str

class ContraintesUpdate(BaseModel):
    allergies: Optional[str] = None
    conditions_medicales: Optional[str] = None
    traitements_en_cours: Optional[str] = None

class SouscriptionRequest(BaseModel):
    nom_formule: str

class AnalyseResponse(BaseModel):
    medicament_detecte: Optional[str] = None
    source_information: str
    statut_catalogue: str
    niveau_alerte: str
    reponse_ia: str
    avertissement: str

class HistoriqueOut(BaseModel):
    id: int
    utilisateur_id: int
    medicament_detecte: Optional[str] = None
    question: str
    reponse_ia: str
    niveau_alerte: str
    verifie_admin: bool = False
    date_creation: datetime

    class Config:
        from_attributes = True

class MedicamentCreate(BaseModel):
    nom_commercial: str = Field(..., min_length=2, max_length=160)
    principe_actif: str = Field(..., min_length=2, max_length=160)
    posologie: str = Field(..., min_length=3)
    effets_secondaires: str = Field(..., min_length=3)
    sans_prescription: bool = True

class MedicamentOut(BaseModel):
    id: int
    nom_commercial: str
    principe_actif: str
    posologie: str
    effets_secondaires: str
    sans_prescription: bool
    statut_validation: str
    points_validation: int
    nombre_votes: int
    est_deprecie: bool
    motif_depreciation: Optional[str] = None
    auteur_id: int
    date_creation: datetime

    class Config:
        from_attributes = True

class DeprecierRequest(BaseModel):
    motif: str = Field(..., min_length=3)

class EvaluationItem(BaseModel):
    question: str
    reponse_attendue: str
    reponse_generee: str
    est_pertinente: bool

class EvaluationRequest(BaseModel):
    items: List[EvaluationItem] = Field(..., min_length=1)
    total_bonnes_reponses_existantes: int = Field(..., ge=1)

class EvaluationResponse(BaseModel):
    bonnes_reponses_trouvees: int
    ensemble_reponses_trouvees: int
    total_bonnes_reponses_existantes: int
    precision: float
    rappel: float
    f_score: float
    points_gagnes: int
    nouveau_total_points: int

class OffreCreate(BaseModel):
    nom_formule: str = Field(..., min_length=2, max_length=100)
    tarif_mensuel: float = Field(..., ge=0)
    description: str = Field(..., min_length=3)

class OffreOut(BaseModel):
    id: int
    nom_formule: str
    tarif_mensuel: float
    description: str
    actif: bool

    class Config:
        from_attributes = True

class StatutCompteUpdate(BaseModel):
    statut_compte: str
