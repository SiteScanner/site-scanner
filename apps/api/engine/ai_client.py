from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
from typing import TypeVar

import httpx
from pydantic import BaseModel
from sqlalchemy import select

from app.config import settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


class AiClientError(RuntimeError):
    """Raised when the configured LLM provider fails or is unavailable."""


FALLBACK_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
    "gemini-3.5-flash-lite",
]


def _extract_json_block(raw_text: str) -> str:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start : end + 1]
    return text


def _read_image_b64(path: str) -> str | None:
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, "rb") as fh:
            data = fh.read()
        if not data or len(data) > 8 * 1024 * 1024:
            return None
        return base64.b64encode(data).decode("ascii")
    except OSError:
        return None


def _generate_gemini_sync(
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
            parsed = response_model.model_validate_json(_extract_json_block(raw_text))
            return parsed, f"gemini/{model_name}"
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            logger.warning("Gemini model %s failed: %s", model_name, type(exc).__name__)
            continue

    raise AiClientError(f"Gemini request failed across models {models_to_try}: {last_exc}")


async def _generate_openai_async(
    *,
    system_instruction: str,
    user_prompt: str,
    response_model: type[T],
    model_name: str,
    api_key: str,
    image_paths: list[str] | None = None,
) -> tuple[T, str]:
    schema_hint = json.dumps(response_model.model_json_schema(), ensure_ascii=False)
    full_system = (
        f"{system_instruction}\n\n"
        f"Return strictly valid JSON conforming to this JSON Schema:\n{schema_hint}"
    )

    user_content: list[dict] = [{"type": "text", "text": user_prompt}]
    for path in (image_paths or [])[:3]:
        b64 = _read_image_b64(path)
        if b64:
            user_content.append(
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/png;base64,{b64}", "detail": "low"},
                }
            )

    payload = {
        "model": model_name,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": full_system},
            {
                "role": "user",
                "content": user_content if len(user_content) > 1 else user_prompt,
            },
        ],
    }

    async with httpx.AsyncClient(timeout=settings.ai_timeout_sec) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
        )
    if resp.status_code >= 400:
        raise AiClientError(f"OpenAI ({model_name}) HTTP {resp.status_code}: {resp.text[:260]}")
    data = resp.json()
    raw_text = (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
    if not raw_text:
        raise AiClientError(f"OpenAI ({model_name}) returned empty content.")
    parsed = response_model.model_validate_json(_extract_json_block(raw_text))
    return parsed, f"openai/{model_name}"


async def _generate_claude_async(
    *,
    system_instruction: str,
    user_prompt: str,
    response_model: type[T],
    model_name: str,
    api_key: str,
    image_paths: list[str] | None = None,
) -> tuple[T, str]:
    schema_hint = json.dumps(response_model.model_json_schema(), ensure_ascii=False)
    full_system = (
        f"{system_instruction}\n\n"
        f"Return ONLY a single strictly valid JSON object (no markdown fences, no prose) "
        f"matching this JSON Schema:\n{schema_hint}"
    )

    user_blocks: list[dict] = [{"type": "text", "text": user_prompt}]
    for path in (image_paths or [])[:3]:
        b64 = _read_image_b64(path)
        if b64:
            user_blocks.append(
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": b64,
                    },
                }
            )

    payload = {
        "model": model_name,
        "max_tokens": 4096,
        "temperature": 0.2,
        "system": full_system,
        "messages": [{"role": "user", "content": user_blocks}],
    }

    async with httpx.AsyncClient(timeout=settings.ai_timeout_sec) as client:
        resp = await client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
            },
            json=payload,
        )
    if resp.status_code >= 400:
        raise AiClientError(f"Claude ({model_name}) HTTP {resp.status_code}: {resp.text[:260]}")
    data = resp.json()
    blocks = data.get("content") or []
    raw_text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
    if not raw_text:
        raise AiClientError(f"Claude ({model_name}) returned empty content.")
    parsed = response_model.model_validate_json(_extract_json_block(raw_text))
    return parsed, f"claude/{model_name}"


async def _load_ordered_providers() -> list[dict]:
    """Loads configured AI providers from DB with active provider first, plus .env fallback for Gemini."""
    from app.database import AsyncSessionLocal
    from app.models import AiProviderConfigModel

    providers: list[dict] = []
    try:
        async with AsyncSessionLocal() as db:
            rows = (await db.execute(select(AiProviderConfigModel))).scalars().all()
            for r in rows:
                env_key = settings.gemini_api_key if r.provider == "gemini" else ""
                eff_key = (r.api_key or "").strip() or (env_key or "").strip()
                if eff_key and r.is_enabled:
                    providers.append(
                        {
                            "provider": r.provider,
                            "api_key": eff_key,
                            "model": r.default_model,
                            "is_active": bool(r.is_active),
                        }
                    )
    except Exception:
        pass

    providers.sort(key=lambda x: (0 if x["is_active"] else 1))

    if not providers and (settings.gemini_api_key or "").strip():
        providers.append(
            {
                "provider": "gemini",
                "api_key": settings.gemini_api_key.strip(),
                "model": settings.ai_model or "gemini-2.5-flash",
                "is_active": True,
            }
        )
    return providers


async def test_ai_provider_connection(
    *, provider: str, api_key: str, model_name: str
) -> tuple[bool, str]:
    """Performs a lightweight live API test against Gemini, OpenAI, or Claude."""
    clean_key = (api_key or "").strip()
    if not clean_key:
        return False, "API key is empty."

    try:
        if provider == "gemini":
            def _ping_gemini() -> str:
                from google import genai  # type: ignore

                client = genai.Client(api_key=clean_key)
                resp = client.models.generate_content(
                    model=model_name or "gemini-2.5-flash",
                    contents="Reply with OK",
                )
                return (getattr(resp, "text", None) or "OK").strip()[:40]

            reply = await asyncio.wait_for(asyncio.to_thread(_ping_gemini), timeout=20)
            return True, f"Connected to Google Gemini ({model_name}) · Reply: {reply}"

        if provider == "openai":
            async with httpx.AsyncClient(timeout=20) as client:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {clean_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model_name or "gpt-4o-mini",
                        "max_tokens": 10,
                        "messages": [{"role": "user", "content": "Reply with OK"}],
                    },
                )
            if resp.status_code >= 400:
                return False, f"OpenAI HTTP {resp.status_code}: {resp.text[:180]}"
            return True, f"Connected to OpenAI ({model_name}) successfully."

        if provider == "claude":
            async with httpx.AsyncClient(timeout=20) as client:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": clean_key,
                        "anthropic-version": "2023-06-01",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model_name or "claude-sonnet-4-5-20250929",
                        "max_tokens": 10,
                        "messages": [{"role": "user", "content": "Reply with OK"}],
                    },
                )
            if resp.status_code >= 400:
                return False, f"Claude HTTP {resp.status_code}: {resp.text[:180]}"
            return True, f"Connected to Anthropic Claude ({model_name}) successfully."

        return False, f"Unsupported provider: {provider}"
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)[:220]


async def generate_structured_audit(
    *,
    system_instruction: str,
    user_prompt: str,
    response_model: type[T],
    model: str | None = None,
    image_paths: list[str] | None = None,
) -> tuple[T, str]:
    """
    Unified multi-provider AI audit router.
    Uses the active Admin-configured provider (Gemini, OpenAI, or Claude) with
    automatic fallback to any other connected provider on failure.
    """
    providers = await _load_ordered_providers()
    if not providers:
        raise AiClientError(
            "No AI provider is configured. Connect Google Gemini, OpenAI, or Anthropic Claude in Admin -> AI Integrations."
        )

    last_exc: Exception | None = None
    for cfg in providers:
        prov = cfg["provider"]
        key = cfg["api_key"]
        chosen_model = model or cfg["model"]
        try:
            if prov == "gemini":
                models_to_try = [chosen_model] + [
                    m for m in FALLBACK_MODELS if m != chosen_model
                ]
                return await asyncio.wait_for(
                    asyncio.to_thread(
                        _generate_gemini_sync,
                        system_instruction=system_instruction,
                        user_prompt=user_prompt,
                        response_model=response_model,
                        models_to_try=models_to_try,
                        api_key=key,
                        image_paths=image_paths,
                    ),
                    timeout=settings.ai_timeout_sec,
                )
            if prov == "openai":
                return await _generate_openai_async(
                    system_instruction=system_instruction,
                    user_prompt=user_prompt,
                    response_model=response_model,
                    model_name=chosen_model,
                    api_key=key,
                    image_paths=image_paths,
                )
            if prov == "claude":
                return await _generate_claude_async(
                    system_instruction=system_instruction,
                    user_prompt=user_prompt,
                    response_model=response_model,
                    model_name=chosen_model,
                    api_key=key,
                    image_paths=image_paths,
                )
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            logger.warning("AI provider %s failed, trying fallback: %s", prov, exc)
            continue

    raise AiClientError(f"All configured AI providers failed: {last_exc}")


def safe_json_dumps(data: object, max_chars: int | None = None) -> str:
    raw = json.dumps(data, ensure_ascii=False, default=str)
    limit = max_chars or settings.ai_max_evidence_chars
    if len(raw) > limit:
        return raw[:limit] + "... [TRUNCATED]"
    return raw
