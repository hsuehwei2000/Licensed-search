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

## Backend setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:SEALION_API_KEY = "<your_sealion_key>"
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

## Frontend setup

```powershell
cd frontend
python -m http.server 5500
```

Open `http://127.0.0.1:5500`.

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
