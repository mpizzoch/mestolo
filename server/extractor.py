"""Trasforma il testo di un post in una ricetta strutturata usando Claude."""
import json
import os

import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")

client = anthropic.AsyncAnthropic()  # legge ANTHROPIC_API_KEY

RECIPE_SCHEMA = {
    "type": "object",
    "properties": {
        "is_recipe": {"type": "boolean"},
        "title": {"type": "string"},
        "description": {"type": "string"},
        "servings": {"type": "string"},
        "prep_time": {"type": "string"},
        "cook_time": {"type": "string"},
        "ingredient_groups": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "quantity": {"type": "string"},
                                "unit": {"type": "string"},
                                "name": {"type": "string"},
                                "note": {"type": "string"},
                            },
                            "required": ["quantity", "unit", "name", "note"],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["name", "items"],
                "additionalProperties": False,
            },
        },
        "steps": {"type": "array", "items": {"type": "string"}},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "is_recipe", "title", "description", "servings", "prep_time",
        "cook_time", "ingredient_groups", "steps", "tags",
    ],
    "additionalProperties": False,
}

SYSTEM = """Estrai ricette da post social (didascalie Instagram, trascrizioni, pagine web).
Rispondi in italiano; se la ricetta è in un'altra lingua, traducila in italiano.
- ingredient_groups: usa un solo gruppo con name "" se la ricetta non distingue sezioni (es. "Per la base", "Per la crema").
- quantity e unit separati ("200", "g"); stringa vuota se assenti ("q.b." va in quantity).
- steps: passaggi chiari e completi, uno per elemento, senza numerazione.
- Ignora hashtag, call to action ("salva il post", "seguimi"), sponsorizzazioni.
- Se mancano i passaggi ma gli ingredienti ci sono, ricava passaggi ragionevoli solo se ovvi dal testo; non inventare dosi.
- servings/prep_time/cook_time: stringa vuota se non indicati.
- tags: 2-5 etichette brevi in minuscolo (es. "dolce", "vegetariano", "pasta").
- Se il testo non contiene una ricetta, is_recipe=false e gli altri campi vuoti."""


class ExtractionError(Exception):
    pass


async def extract_recipe(text: str) -> dict:
    response = await client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={
            "effort": "low",
            "format": {"type": "json_schema", "schema": RECIPE_SCHEMA},
        },
        system=SYSTEM,
        messages=[{"role": "user", "content": f"<post>\n{text}\n</post>"}],
    )
    if response.stop_reason == "refusal":
        raise ExtractionError("Il modello ha rifiutato la richiesta.")
    if response.stop_reason == "max_tokens":
        raise ExtractionError("Risposta troncata.")
    raw = next((b.text for b in response.content if b.type == "text"), None)
    if not raw:
        raise ExtractionError("Risposta vuota dal modello.")
    return json.loads(raw)
