import re
from pathlib import Path
from typing import Any, Dict, List, Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from sealion_client import SeaLionClient

app = FastAPI(title="Licensed AI Search via SEA LION")
PROJECT_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIR = PROJECT_ROOT / "frontend"

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

sealion = SeaLionClient()

URL_PATTERN = re.compile(r"(?P<url>(?:https?://)?(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:/[^\s]*)?)")

DEFAULT_DEMO_SOURCE = {
    "title": "Security chief wants reports on insider threats, assures measures to protect sensitive data",
    "publisher": "The Manila Times",
    "url": "https://www.manilatimes.net/2026/03/06/news/security-chief-wants-reports-on-insider-threats-assures-measures-to-protect-sensitive-data/2294621",
    "content": (
        "The article reports that the national security leadership asked government offices to report possible insider threats "
        "and said stronger measures are being put in place to protect sensitive information systems and official data. "
        "It frames the effort as a preventive security posture focused on internal risk monitoring, cross-agency reporting, "
        "and tighter safeguards around confidential materials and digital infrastructure."
    ),
    "requests": 1,
    "estimated_license_cost": 0.003,
    "currency": "USD",
    "license_scope": {
        "mode": "demo",
        "licenseType": "SIMULATED_ON_DEMAND_LICENSE",
    },
    "raw_metadata": {
        "simulated": True,
        "provider": "manila_times_demo",
        "fixture": "default",
    },
}

DEMO_SOURCE_FIXTURES = {
    "https://www.manilatimes.net/2026/03/08/news/chinas-maritime-militia-presence-in-south-china-sea-hit-record-high-in-2025-says-us-based-monitor/2295415": {
        "title": "China's maritime militia presence in South China Sea hit record high in 2025, says US-based monitor",
        "publisher": "The Manila Times",
        "url": "https://www.manilatimes.net/2026/03/08/news/chinas-maritime-militia-presence-in-south-china-sea-hit-record-high-in-2025-says-us-based-monitor/2295415",
        "content": (
            "The article says a US-based monitoring group reported that China's maritime militia presence in the South China Sea "
            "reached a record level in 2025. It describes the militia as part of Beijing's gray-zone presence at sea and frames "
            "the finding as evidence of a sustained and growing maritime footprint in contested waters. The report emphasizes the "
            "scale of the militia's activity, the strategic pressure it creates in disputed areas, and the broader regional security implications."
        ),
        "requests": 1,
        "estimated_license_cost": 0.003,
        "currency": "USD",
        "license_scope": {
            "mode": "demo",
            "licenseType": "SIMULATED_ON_DEMAND_LICENSE",
        },
        "raw_metadata": {
            "simulated": True,
            "provider": "manila_times_demo",
            "fixture": "south_china_sea_militia",
        },
    },
}

DEMO_RETRIEVAL_MESSAGE = "Using simulated Manila Times demo retrieval with synthetic licensing economics."


class SourceItem(BaseModel):
    title: str
    publisher: str
    url: str
    content: str = ""
    requests: int = 1
    estimated_license_cost: float = 0.0
    currency: str = "USD"
    license_scope: Dict[str, Any] = Field(default_factory=dict)
    raw_metadata: Dict[str, Any] = Field(default_factory=dict)


class CostItem(BaseModel):
    requests: int = 0
    estimated_license_cost: float = 0.0
    currency: str = "USD"


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    model: str | None = None


class SearchResponse(BaseModel):
    answer: str
    sources: List[SourceItem] = Field(default_factory=list)
    costs: List[CostItem] = Field(default_factory=list)
    retrieval_used: bool = True
    retrieval_status: Literal["success"] = "success"
    retrieval_message: str = DEMO_RETRIEVAL_MESSAGE


@app.on_event("startup")
def startup_load_models() -> None:
    try:
        sealion.refresh_models()
    except Exception:
        sealion.available_models = []


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
def api_config() -> Dict[str, Any]:
    return {
        "demoRetrievalEnabled": True,
        "statusMessage": DEMO_RETRIEVAL_MESSAGE,
    }


@app.get("/models")
def models() -> Dict[str, Any]:
    return {
        "models": sealion.available_models,
        "message": (
            ""
            if sealion.available_models
            else "No SEA LION models available for this API key."
        ),
    }


@app.get("/debug")
def debug_info() -> Dict[str, Any]:
    return {
        "base_url": sealion.base_url,
        "models_url": sealion.models_url,
        "models_count": len(sealion.available_models),
    }


@app.post("/api/search", response_model=SearchResponse)
def api_search(payload: SearchRequest) -> SearchResponse:
    query = payload.query.strip()
    model = (payload.model or "").strip()

    if not query:
        raise HTTPException(status_code=400, detail="query is required")
    if not sealion.available_models:
        raise HTTPException(
            status_code=400,
            detail="No SEA LION models available for this API key.",
        )

    selected_model = model or sealion.available_models[0]
    if selected_model not in sealion.available_models:
        raise HTTPException(
            status_code=400,
            detail="This SEA LION API key is not allowed to use the selected model. Please choose another available model.",
        )

    source = _pick_demo_source(query)
    cost = {
        "requests": source["requests"],
        "estimated_license_cost": source["estimated_license_cost"],
        "currency": source["currency"],
    }

    try:
        answer = sealion.generate_answer(
            query,
            [source],
            selected_model,
            source_note=f"Simulated Manila Times demo source was used for this answer: {source['title']}",
        )
        return SearchResponse(
            answer=answer,
            sources=[source],
            costs=[cost],
            retrieval_used=True,
            retrieval_status="success",
            retrieval_message=DEMO_RETRIEVAL_MESSAGE,
        )
    except PermissionError:
        raise HTTPException(
            status_code=403,
            detail="This SEA LION API key is not allowed to use the selected model. Please choose another available model.",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to complete search right now.") from exc


@app.post("/search", response_model=SearchResponse)
def legacy_search(payload: SearchRequest) -> SearchResponse:
    return api_search(payload)


def _pick_demo_source(query: str) -> Dict[str, Any]:
    for candidate in _extract_urls(query):
        if candidate in DEMO_SOURCE_FIXTURES:
            return dict(DEMO_SOURCE_FIXTURES[candidate])
    return dict(DEFAULT_DEMO_SOURCE)


def _extract_urls(text: str) -> List[str]:
    urls: List[str] = []
    seen: set[str] = set()
    for match in URL_PATTERN.finditer(text or ""):
        candidate = match.group("url").rstrip(").,!?]}")
        normalized = candidate if candidate.startswith(("http://", "https://")) else f"https://{candidate}"
        if normalized not in seen:
            seen.add(normalized)
            urls.append(normalized)
    return urls


@app.get("/", include_in_schema=False)
def serve_frontend() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "index.html")


app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
