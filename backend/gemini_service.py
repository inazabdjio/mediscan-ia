import os
import json
import time
from typing import Optional, Tuple, List, Dict, Any
from google import genai
from google.genai import types

AVERTISSEMENT_MEDICAL = (
    "Avertissement : ces informations sont fournies à titre éducatif et ne remplacent "
    "en aucun cas l'avis d'un médecin ou d'un pharmacien."
)

MODELES_PAR_PLAN = {
    "MAX": [
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash-lite",
    ],
    "PRO": [
        "gemini-2.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
    ],
    "FREE": [
        "gemini-2.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
    ],
}


def _est_erreur_transitoire(exc: Exception) -> bool:
    texte = str(exc).upper()
    marqueurs = (
        "503",
        "UNAVAILABLE",
        "429",
        "RESOURCE_EXHAUSTED",
        "DEADLINE_EXCEEDED",
        "504",
        "500",
        "INTERNAL",
        "NOT_FOUND",
        "HIGH DEMAND",
    )
    return any(m in texte for m in marqueurs)


def _generer_avec_fallback(
    client: genai.Client,
    modeles_candidats: List[str],
    contents: List[Any],
    system_instruction: str,
    temperature: float,
    max_output_tokens: int,
) -> str:
    derniere_erreur: Optional[Exception] = None

    for modele in modeles_candidats:
        cfg = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
        )

        for tentative in range(2):
            try:
                response = client.models.generate_content(
                    model=modele,
                    contents=contents,
                    config=cfg,
                )
                texte = (getattr(response, "text", None) or "").strip()
                if texte:
                    return texte
            except Exception as exc:
                derniere_erreur = exc
                if _est_erreur_transitoire(exc):
                    time.sleep(0.6 * (tentative + 1))
                    if tentative == 1:
                        break
                else:
                    if tentative == 0:
                        time.sleep(0.4)
                    else:
                        break

    raise RuntimeError(
        f"Le service IA Gemini est temporairement indisponible. Réessayez dans quelques instants. ({derniere_erreur})"
    )


def analyser_avec_gemini(
    question: str,
    medicament_nom: Optional[str],
    image_bytes: Optional[bytes],
    image_mime_type: Optional[str],
    allergies: Optional[str],
    conditions_medicales: Optional[str],
    traitements_en_cours: Optional[str],
    formule_abonnement: str,
    catalogue_items: List[Dict[str, Any]],
) -> Tuple[Optional[str], str, str, str, str]:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("La clé GEMINI_API_KEY est manquante dans .env ou Render.")

    client = genai.Client(api_key=api_key)

    plan = (formule_abonnement or "FREE").upper()
    if "MAX" in plan or "ANNUEL" in plan:
        cle_plan = "MAX"
        max_tokens = 1200
        profondeur_consigne = (
            "Abonnement IA MAX : fournis une analyse exhaustive, structurée et approfondie "
            "(identification, posologie détaillée, effets secondaires fréquents et rares, interactions "
            "potentielles, précautions et contrôle strict des contraintes de l'usager)."
        )
    elif "PRO" in plan or "PLUS" in plan or "MENSUEL" in plan:
        cle_plan = "PRO"
        max_tokens = 900
        profondeur_consigne = (
            "Abonnement IA PRO : fournis une réponse claire, détaillée et personnalisée avec "
            "posologie, effets secondaires clés, recommandations et vérification des contraintes."
        )
    else:
        cle_plan = "FREE"
        max_tokens = 650
        profondeur_consigne = (
            "Abonnement IA FREE : fournis une réponse claire, concise et fiable sur l'essentiel "
            "(identification, posologie usuelle, effets secondaires principaux et alerte contraintes)."
        )

    contraintes_texte = (
        f"- Allergies : {allergies or 'Aucune'}\n"
        f"- Pathologies / état : {conditions_medicales or 'Aucun'}\n"
        f"- Traitements en cours : {traitements_en_cours or 'Aucun'}"
    )

    system_instruction = (
        "Tu es un assistant pharmaceutique et médical intelligent en français. "
        "Tu disposes du catalogue interne de la plateforme (médicaments enregistrés et leur statut : "
        "VALIDE, DEPRECIE, EN_ATTENTE_VALIDATION). "
        "1) Si le médicament (identifié par image ou nom) figure dans le catalogue interne, indique "
        "clairement son statut dans la base et appuie-toi dessus en priorité. "
        "2) Si le médicament ou la question concerne un médicament ABSENT de la base de données, "
        "réponds quand même de manière utile grâce à tes connaissances médicales générales via Gemini, "
        "en précisant explicitement que ce médicament ne figure pas dans le catalogue de la base "
        "et provient d'une source externe / connaissances générales IA. "
        "3) Croise toujours la réponse avec les contraintes de l'usager et signale tout risque "
        "(allergie, grossesse, interaction, médicament déprécié).\n"
        f"{profondeur_consigne}\n"
        "À la toute fin de ta réponse, ajoute exactement une ligne JSON :\n"
        'SYNTHESE_JSON: {"medicament": "...", "source": "BASE_INTERNE|SOURCE_EXTERNE_IA|MIXTE", "statut": "VALIDE|DEPRECIE|EN_ATTENTE|HORS_BASE", "alerte": "INFO|ATTENTION|ALERTE"}'
    )

    prompt_utilisateur = (
        f"Catalogue interne de la base de données :\n{json.dumps(catalogue_items, ensure_ascii=False)}\n\n"
        f"Contraintes de l'usager :\n{contraintes_texte}\n\n"
        f"Nom de médicament saisi : {medicament_nom or 'Non précisé'}\n"
        f"Question : {question}"
    )

    contents: List[Any] = []
    if image_bytes and image_mime_type:
        contents.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime_type))
    contents.append(prompt_utilisateur)

    texte_complet = _generer_avec_fallback(
        client=client,
        modeles_candidats=MODELES_PAR_PLAN[cle_plan],
        contents=contents,
        system_instruction=system_instruction,
        temperature=0.25,
        max_output_tokens=max_tokens,
    )

    medicament_detecte = medicament_nom
    source_info = "SOURCE_EXTERNE_IA"
    statut_catalogue = "HORS_BASE"
    niveau_alerte = "INFO"
    reponse_propre = texte_complet

    if "SYNTHESE_JSON:" in texte_complet:
        avant, apres = texte_complet.split("SYNTHESE_JSON:", 1)
        reponse_propre = avant.strip()
        try:
            json_str = apres.strip()
            start_idx = json_str.find("{")
            end_idx = json_str.rfind("}")
            if start_idx != -1 and end_idx != -1:
                parsed = json.loads(json_str[start_idx : end_idx + 1])
                medicament_detecte = parsed.get("medicament") or medicament_detecte
                source_info = parsed.get("source") or source_info
                statut_catalogue = parsed.get("statut") or statut_catalogue
                niveau_alerte = parsed.get("alerte") or niveau_alerte
        except Exception:
            pass

    return medicament_detecte, source_info, statut_catalogue, niveau_alerte, reponse_propre