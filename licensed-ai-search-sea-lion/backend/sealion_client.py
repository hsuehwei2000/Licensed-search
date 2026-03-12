import os
from typing import Dict, List

import requests
from openai import OpenAI
from openai import APIStatusError


class SeaLionClient:
    def __init__(self) -> None:
        self.base_url = os.getenv("SEALION_BASE_URL", "https://api.sea-lion.ai/v1")
        self.models_url = "https://api.sea-lion.ai/v1/models"
        self.api_key = os.getenv("SEALION_API_KEY", "")
        self.client = OpenAI(
            api_key=self.api_key,
            base_url=self.base_url,
        )
        self.available_models: List[str] = []
        self.default_thinking_mode = os.getenv("SEALION_THINKING_MODE", "off")

    def refresh_models(self) -> List[str]:
        if not self.api_key:
            self.available_models = []
            return self.available_models

        headers = {"Authorization": f"Bearer {self.api_key}"}
        response = requests.get(self.models_url, headers=headers, timeout=20)
        response.raise_for_status()

        payload = response.json()
        data = payload.get("data", []) if isinstance(payload, dict) else []
        models: List[str] = []
        for item in data:
            if isinstance(item, dict) and item.get("id"):
                models.append(str(item["id"]))

        self.available_models = models
        return self.available_models

    def should_fetch_content(self, question: str, model: str) -> bool:
        prompt = (
            "Decide whether external licensed content is needed to answer the user question. "
            "Respond with ONLY one word: YES or NO.\n\n"
            f"Question: {question}"
        )

        try:
            result = self.client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
                **self._reasoning_kwargs(model),
            )
        except APIStatusError as exc:
            if self._is_model_access_error(exc):
                raise PermissionError(
                    "This SEA LION API key is not allowed to use the selected model. "
                    "Please choose another available model."
                ) from exc
            raise

        text = (result.choices[0].message.content or "").strip().upper()
        return text.startswith("YES")

    def generate_answer(
        self,
        question: str,
        articles: List[Dict[str, str]],
        model: str,
        source_note: str = "",
    ) -> str:
        if not articles:
            no_source_prompt = (
                "You have no licensed articles available. "
                "Answer cautiously and say no licensed sources were retrieved.\n\n"
                f"{source_note}\n\n"
                f"Question: {question}"
            )
            try:
                result = self.client.chat.completions.create(
                    model=model,
                    messages=[{"role": "user", "content": no_source_prompt}],
                    temperature=0.2,
                    **self._reasoning_kwargs(model),
                )
            except APIStatusError as exc:
                if self._is_model_access_error(exc):
                    raise PermissionError(
                        "This SEA LION API key is not allowed to use the selected model. "
                        "Please choose another available model."
                    ) from exc
                raise
            return (result.choices[0].message.content or "").strip()

        context_lines = []
        for i, article in enumerate(articles, start=1):
            context_lines.append(
                f"[{i}] {article.get('title', 'Untitled')}\n"
                f"Publisher: {article.get('publisher', 'Unknown publisher')}\n"
                f"URL: {article.get('url', '')}\n"
                f"Snippet: {article.get('content', '')}"
            )

        context = "\n\n".join(context_lines)

        prompt = (
            "Use ONLY the provided licensed sources to answer the question. "
            "Cite claims with bracket references like [1], [2]. "
            "Keep it concise and factual.\n\n"
            f"{source_note}\n\n"
            f"Question: {question}\n\n"
            f"Licensed Sources:\n{context}"
        )

        try:
            result = self.client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.2,
                **self._reasoning_kwargs(model),
            )
        except APIStatusError as exc:
            if self._is_model_access_error(exc):
                raise PermissionError(
                    "This SEA LION API key is not allowed to use the selected model. "
                    "Please choose another available model."
                ) from exc
            raise

        return (result.choices[0].message.content or "").strip()

    def _reasoning_kwargs(self, model: str) -> Dict[str, Dict[str, str]]:
        if "-R" not in model:
            return {}
        return {
            "extra_body": {
                "chat_template_kwargs": {
                    "thinking_mode": self.default_thinking_mode,
                }
            }
        }

    def _is_model_access_error(self, exc: APIStatusError) -> bool:
        if exc.status_code == 401:
            return True
        text = ""
        if exc.response is not None:
            text = exc.response.text or ""
        return "key_model_access_denied" in text
