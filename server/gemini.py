"""Google Gemini, used instead of Claude when GEMINI_API_KEY is set."""

import logging
import os

import httpx
from fastapi import HTTPException

API = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_MODEL = "gemini-3.1-flash-lite"

log = logging.getLogger("grimoire")


def enabled() -> bool:
    return bool(os.getenv("GEMINI_API_KEY"))


def http_client(timeout: float) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout)


async def generate(
    system: str, text: str, max_tokens: int, schema: dict | None = None, timeout: float = 60, tries: int = 1
) -> str:
    """Send one request and return the reply's text. More tries only help when Gemini is slow or busy."""
    for left in reversed(range(tries)):
        try:
            return await send(system, text, max_tokens, schema, timeout)
        except HTTPException as error:
            if not left or error.status_code != 504 and "busy" not in error.detail:
                raise
    raise AssertionError("tries must be at least 1")


async def send(system: str, text: str, max_tokens: int, schema: dict | None, timeout: float) -> str:
    config: dict = {"maxOutputTokens": max_tokens}
    if schema:
        config |= {"responseMimeType": "application/json", "responseJsonSchema": schema}
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": text}]}],
        "generationConfig": config,
    }
    model = os.getenv("GEMINI_MODEL") or DEFAULT_MODEL
    try:
        async with http_client(timeout) as client:
            response = await client.post(
                f"{API}/{model}:generateContent",
                json=body,
                headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
            )
    except httpx.TimeoutException:
        raise HTTPException(504, "Gemini took too long to answer. Try again.")
    except httpx.HTTPError:
        raise HTTPException(502, "Couldn't reach Gemini. Check your internet connection.")

    if response.status_code != 200:
        log.error("Gemini API error %s: %s", response.status_code, response.text[:1000])
        if response.status_code in (401, 403) or "API_KEY_INVALID" in response.text:
            raise HTTPException(503, "Google rejected the API key. Check GEMINI_API_KEY in the .env file.")
        if response.status_code == 429:
            raise HTTPException(429, "Gemini's usage limit was reached. Wait a minute and try again.")
        if response.status_code == 503:
            raise HTTPException(503, "Gemini is busy right now. Try again in a moment.")
        raise HTTPException(
            502, f"Gemini returned an error ({response.status_code}). Details are in the server window."
        )

    candidate = (response.json().get("candidates") or [{}])[0]
    reason = candidate.get("finishReason")
    if reason == "MAX_TOKENS":
        raise HTTPException(502, "Gemini's answer was cut off. Try a shorter selection.")
    if reason != "STOP":  # blocked prompts have no candidate at all
        raise HTTPException(422, "Gemini declined to work on this text.")
    parts = candidate.get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts if not p.get("thought"))
