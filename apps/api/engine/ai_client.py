from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import TypeVar

from pydantic import BaseModel

from app.config import settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


class AiClientError(RuntimeError):
    """Raised when the configured LLM provider fails or is unavailable."""


FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-2.5-pro",
]


def _generate_sync(
    *,
    system_instruction: str,
    user_prompt: str,
    response_model: type[T],
    models_to_try: list[str],
    api_key: str,
    image_paths: list[str] | None = None,
) -> tuple[T, str]:
    from google import genai  # type: ignore
    from google.genai import types  # type: ignore

    client = genai.Client(api_key=api_key)
    last_exc: Exception | None = None

    contents: list[object] = [user_prompt]
    for path in (image_paths or [])[:3]:
        if path and os.path.isfile(path):
            try:
                with open(path, "rb") as fh:
                    img_bytes = fh.read()
                if img_bytes and len(img_bytes) <= 8 * 1024 * 1024:
                    contents.append(
                        types.Part.from_bytes(data=img_bytes, mime_type="image/png")
                    )
            except OSError:
                continue

    for model_name in models_to_try:
        try:
            config = types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.2,
                response_mime_type="application/json",
                response_schema=response_model,
            )
            response = client.models.generate_content(
                model=model_name,
                contents=contents if len(contents) > 1 else user_prompt,
                config=config,
            )
            raw_text = (getattr(response, "text", None) or "").strip()
            if not raw_text:
                raise AiClientError(f"Gemini ({model_name}) returned an empty response body.")
            parsed = response_model.model_validate_json(raw_text)
            return parsed, model_name
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            logger.warning("Gemini model %s failed: %s", model_name, type(exc).__name__)
            continue

    raise AiClientError(f"Gemini request failed across models {models_to_try}: {last_exc}")


async def generate_structured_audit(
    *,
    system_instruction: str,
    user_prompt: str,
    response_model: type[T],
    model: str | None = None,
    image_paths: list[str] | None = None,
) -> tuple[T, str]:
    """
    Invoke Google Gemini asynchronously with strict Pydantic JSON schema output,
    optional multimodal screenshot vision, automatic model fallback on 503/404 spikes,
    timeout protection, and retry.
    """
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        raise AiClientError("GEMINI_API_KEY is not configured in apps/api/.env")

    primary_model = (model or settings.ai_model or "gemini-3.5-flash-lite").strip()
    models_to_try = list(dict.fromkeys([primary_model, *FALLBACK_MODELS]))
    timeout_sec = max(15, int(settings.ai_timeout_sec or 90))

    last_err: Exception | None = None
    for attempt in range(2):
        try:
            return await asyncio.wait_for(
                asyncio.to_thread(
                    _generate_sync,
                    system_instruction=system_instruction,
                    user_prompt=user_prompt,
                    response_model=response_model,
                    models_to_try=models_to_try,
                    api_key=api_key,
                    image_paths=image_paths,
                ),
                timeout=timeout_sec,
            )
        except asyncio.TimeoutError:
            last_err = AiClientError(f"Gemini audit timed out after {timeout_sec}s")
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            msg = str(exc).lower()
            transient = any(tok in msg for tok in ("429", "503", "unavailable", "rate", "overloaded"))
            if attempt == 0 and transient:
                await asyncio.sleep(2.0)
                continue
            break

    raise AiClientError(str(last_err))


def safe_json_dumps(data: object, max_chars: int) -> str:
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(text) <= max_chars:
        return text
    return text[: max_chars - 32] + "...[TRUNCATED_FOR_BUDGET]"
