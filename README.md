# Demo Retrieval via SEA LION

Simple chat interface where SEA LION always answers using one fixed Manila Times demo source. The app no longer calls TollBit at runtime; every answer records synthetic licensing economics of `1` request and `USD 0.003`.

## Flow

1. User sends a question from the frontend.
2. Backend validates the SEA LION model.
3. Backend injects a fixed Manila Times demo article as retrieval context.
4. SEA LION generates the final answer using that demo source.
5. UI renders the answer, source card, demo retrieval status, and synthetic session cost metrics.

## Structure

```text
licensed-ai-search-sea-lion/
+-- backend/
|   +-- app.py
|   +-- sealion_client.py
|   +-- requirements.txt
+-- frontend/
|   +-- index.html
|   +-- app.js
+-- tests/
|   +-- test_app.py
+-- README.md
```

## Local setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:SEALION_API_KEY = "<your_sealion_key>"
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

For the current local split setup, run the frontend separately:

```powershell
cd frontend
python -m http.server 5500
```

Open `http://127.0.0.1:5500`.

The frontend automatically talks to:
- `http://127.0.0.1:8000` during local frontend development on port `5500`
- the same origin when served by the FastAPI app in deployment

## API summary

- `POST /api/search`
  - Request: `{ "query": "...", "model": "optional-model-id" }`
  - Response includes `answer`, one synthetic Manila Times `source`, one synthetic `cost`, `retrieval_used`, `retrieval_status`, and `retrieval_message`.
- `GET /api/config`
  - Returns frontend-facing demo retrieval status fields.

## Tests

From the repo root:

```powershell
cd C:\Users\katri\licensed-ai-search-sea-lion
python -m unittest discover -s tests -v
```

## Render deploy

This repo includes `render.yaml` for a single Render web service:

- FastAPI serves both the API and the static frontend
- Render installs backend dependencies from `backend/requirements.txt`
- Render starts the app with `uvicorn app:app --host 0.0.0.0 --port $PORT`

To deploy on Render:

1. Create a new Blueprint in Render from this GitHub repo.
2. Select the generated `licensed-ai-search` web service.
3. Set `SEALION_API_KEY` in Render as an environment variable.
4. Deploy.

After deploy, open the Render service URL directly. The frontend and API will share the same domain.
