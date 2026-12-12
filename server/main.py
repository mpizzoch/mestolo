"""Server: espone /api/extract e serve la PWA da ../web."""
import os
from pathlib import Path

import anthropic
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from extractor import ExtractionError, extract_recipe
from instagram import FetchError, fetch_source, find_url

WEB = Path(__file__).resolve().parent.parent / "web"
APP_TOKEN = os.environ.get("APP_TOKEN", "").strip()  # opzionale: protegge l'API se il server è pubblico

app = FastAPI(title="Ricettario")


class ExtractIn(BaseModel):
    url: str | None = None
    text: str | None = None
    image: str | None = None
    fetch: bool = True  # False: il testo è già stato letto (es. dall'app Android)


@app.post("/api/extract")
async def api_extract(body: ExtractIn, request: Request):
    sent = (request.headers.get("x-app-token") or "").strip()
    if APP_TOKEN and sent != APP_TOKEN:
        msg = "manca il codice di accesso" if not sent else "il codice di accesso non è corretto"
        raise HTTPException(401, f"Errore: {msg}. Inseriscilo in Impostazioni ⚙ (lo stesso APP_TOKEN impostato su Render).")

    url = body.url or find_url(body.text or "")
    source = {"text": "", "image": body.image, "author": None, "source_url": url}

    if url and body.fetch:
        try:
            source = await fetch_source(url)
        except FetchError as e:
            # se l'utente ha incollato anche del testo, proviamo con quello
            if not (body.text and len(body.text.replace(url, "").strip()) > 40):
                raise HTTPException(422, str(e))
    if body.text and len(body.text.strip()) > 40 and body.text.strip() != url:
        source["text"] = (source["text"] + "\n\n" + body.text).strip()

    if not source["text"].strip():
        raise HTTPException(400, "Niente da analizzare: condividi un link o incolla la didascalia.")

    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise HTTPException(500, "Sul server manca la variabile ANTHROPIC_API_KEY.")
    try:
        recipe = await extract_recipe(source["text"])
    except anthropic.AuthenticationError:
        raise HTTPException(500, "Chiave API di Anthropic mancante o non valida sul server.")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Troppe richieste, riprova tra poco.")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"Errore dal servizio AI ({e.status_code}).")
    except anthropic.APIConnectionError:
        raise HTTPException(502, "Servizio AI non raggiungibile.")
    except ExtractionError as e:
        raise HTTPException(502, str(e))

    if not recipe.get("is_recipe"):
        raise HTTPException(422, "In questo post non ho trovato una ricetta.")

    recipe.update(image=source.get("image"), author=source.get("author"), source_url=source.get("source_url"))
    return recipe


@app.get("/api/health")
def health():
    return {"ok": True}


# La share target di Android apre /share?...: la gestisce la stessa pagina della PWA
@app.get("/share")
def share_page():
    return FileResponse(WEB / "index.html")


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
