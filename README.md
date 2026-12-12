# Mestolo 🥄

Ricettario per Android: da Instagram tocchi **Condividi → Mestolo** e la ricetta viene salvata con ingredienti e passaggi già separati.

## Come funziona

1. **App web installabile (PWA)** in `web/`. Una volta installata su Android, compare nel menu "Condividi" grazie alla `share_target` del manifest.
2. Instagram passa all'app il **link** del post. L'app lo manda al server (`/api/extract`).
3. **Server** (`server/`, Python + FastAPI):
   - legge la didascalia dalla pagina pubblica "embed" del post (`instagram.py`). Se non riesce, usa i meta tag della pagina;
   - manda il testo a Claude, che restituisce JSON con titolo, porzioni, tempi, gruppi di ingredienti (quantità, unità, nome, nota), passaggi e tag (`extractor.py`).
4. Le ricette e la lista della spesa sono salvate **sul telefono** (localStorage). Dalle Impostazioni puoi esportarle e reimportarle come file JSON.

Funziona anche con link a blog di ricette (usa lo schema.org `Recipe` se presente) e con testo incollato a mano.

## Prova in locale

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r server\requirements.txt
$env:ANTHROPIC_API_KEY = "sk-ant-..."
.venv\Scripts\python -m uvicorn main:app --app-dir server --port 8000
```

Apri http://localhost:8000. La condivisione da Android funziona solo dopo il deploy, perché la PWA richiede HTTPS.

## Pubblicazione (Render, piano gratuito)

1. Carica questa cartella su un repository GitHub.
2. Su [render.com](https://render.com): **New → Blueprint**, poi scegli il repository (usa `render.yaml`).
3. Imposta le variabili:
   - `ANTHROPIC_API_KEY`: la chiave da [console.anthropic.com](https://console.anthropic.com);
   - `APP_TOKEN`: un codice a piacere. Impedisce ad altri di usare il tuo server (e la tua chiave). Va inserito anche nelle Impostazioni ⚙ dell'app.
4. Sul telefono apri l'indirizzo `https://….onrender.com` con **Chrome**, poi menu ⋮ → **Installa app**.
5. Da Instagram: post → ✈️ Condividi → **Altro / Condividi tramite…** → **Mestolo**.

Nota: sul piano gratuito di Render il server si "addormenta" dopo un po' di inattività. La prima condivisione può quindi impiegare ~30-50 secondi.

## Configurazione

| Variabile | Default | Note |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | obbligatoria |
| `APP_TOKEN` | vuoto | se impostato, l'app deve inviarlo (Impostazioni ⚙) |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | circa 0,001 $ a ricetta; `claude-opus-5-5` è più accurato ma costa circa 40 volte di più |

## Limiti noti

- Instagram non ha un'API pubblica per leggere i post altrui. La lettura del link può smettere di funzionare se Instagram cambia le pagine o blocca il server. In quel caso l'app mostra un errore e puoi incollare la didascalia a mano.
- Le ricette dette solo a voce nei Reel (senza testo nella didascalia) non vengono ancora lette. Il prossimo passo sarebbe trascrivere l'audio.
- Le immagini sono link ai server di Instagram e possono scadere dopo qualche giorno.

## App Android (APK)

La cartella `android/` contiene un'app Android nativa (Java, senza librerie esterne):

- mostra il ricettario caricato dal server su Render;
- compare nel menu **Condividi** per link e testo;
- per i post Instagram apre il post in una finestra interna nascosta, che usa **il tuo accesso a Instagram** fatto nell'app (Impostazioni ⚙ → Accedi a Instagram), e ne legge il testo. Il testo va poi al server per l'estrazione.

L'APK viene compilato da GitHub Actions (`.github/workflows/android.yml`) a ogni modifica di `android/` e pubblicato nelle **Releases** del repository.

Per firmare sempre con la stessa chiave (necessario per aggiornare l'app senza disinstallarla) servono due secret del repository: `KEYSTORE_B64` e `KEYSTORE_PASSWORD`. Senza i secret l'APK viene compilato ma non pubblicato.

⚠️ Leggere i contenuti di Instagram in modo automatico è contro le sue regole d'uso, anche con il proprio account. Per un uso personale il rischio è basso, ma Instagram può limitare l'account.
