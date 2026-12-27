"""Server tests. Claude and Gemini are replaced by stand-ins, so these cost nothing to run."""

import json
from types import SimpleNamespace as NS

import httpx
import pytest
from fastapi.testclient import TestClient

import app as server
import gemini

client = TestClient(server.app)
PAGE = NS(url="https://example.org/eiffel", title="Eiffel Tower")


@pytest.fixture(autouse=True)
def no_gemini_key(monkeypatch):
    """The developer's own .env must not decide which provider the tests use."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)


def search(content):
    return NS(type="web_search_tool_result", content=content)


def answer(**overrides):
    body = {"verdict": "correct", "explanation": "Yes.", "correction": None, "fixes": [], "source_urls": [PAGE.url]}
    return NS(type="text", text=json.dumps(body | overrides))


@pytest.fixture
def claude(monkeypatch):
    """Queue up responses; records the requests that were sent."""
    calls, queue = [], []

    async def create(**kwargs):
        calls.append(kwargs)
        content, stop_reason = queue.pop(0)
        return NS(content=content, stop_reason=stop_reason)

    monkeypatch.setattr(server, "get_client", lambda: NS(messages=NS(create=create)))

    def reply(*content, stop_reason="end_turn"):
        queue.append((list(content), stop_reason))

    return NS(reply=reply, calls=calls)


def check(text="The tower opened in 1899."):
    return client.post("/api/check", json={"text": text, "context": text})


def test_correct_with_source(claude):
    claude.reply(search([PAGE]), answer())
    assert check().json()["verdict"] == "correct"
    assert claude.calls[0]["model"] == server.MODEL


def test_correct_without_source_becomes_unsure(claude):
    claude.reply(answer(source_urls=[]))
    assert check().json()["verdict"] == "unsure"


def test_invented_source_is_dropped(claude):
    claude.reply(search([PAGE]), answer(source_urls=["https://made-up.example/"]))
    body = check().json()
    assert body["sources"] == [] and body["verdict"] == "unsure"


def test_wrong_keeps_precise_fix(claude):
    fix = {"wrong": "1899", "right": "1889", "kind": "fact"}
    claude.reply(search([PAGE]), answer(verdict="wrong", correction="The tower opened in 1889.", fixes=[fix]))
    assert check().json()["fixes"] == [fix]


@pytest.mark.parametrize("bad", ["not in the text", "e"])
def test_unusable_fix_falls_back_to_whole_selection(claude, bad):
    claude.reply(
        search([PAGE]),
        answer(verdict="wrong", correction="It opened in 1889.", fixes=[{"wrong": bad, "right": "x"}]),
    )
    assert check().json()["fixes"] == [
        {"wrong": "The tower opened in 1899.", "right": "It opened in 1889.", "kind": "fact"}
    ]


def test_failed_search_is_an_error_not_a_verdict(claude):
    claude.reply(search(NS(error_code="unavailable")), answer(verdict="unsure"))
    assert check().status_code == 502


def test_paused_turn_is_resumed_and_keeps_sources(claude):
    claude.reply(search([PAGE]), stop_reason="pause_turn")
    claude.reply(answer())
    assert check().json()["sources"][0]["url"] == PAGE.url
    assert len(claude.calls) == 2


def test_refusal_and_cut_off_are_errors(claude):
    claude.reply(stop_reason="refusal")
    claude.reply(stop_reason="max_tokens")
    assert check().status_code == 422
    assert check().status_code == 502


def test_missing_credentials_explains_setup(monkeypatch, tmp_path):
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", str(tmp_path))
    response = check()
    assert response.status_code == 503
    assert ".env" in response.json()["detail"]


def test_summarise(claude):
    claude.reply(NS(type="thinking"), NS(type="text", text=" Short. "))
    assert client.post("/api/summarise", json={"text": "Long."}).json() == {"text": "Short."}


# --- Gemini ---


@pytest.fixture
def google(monkeypatch):
    """Queue up Gemini responses."""
    state = NS(queue=[], calls=[])

    def handle(request):
        state.calls.append(json.loads(request.content))
        status, body = state.queue.pop(0)
        return httpx.Response(status, json=body)

    def reply(text, reason="STOP"):
        state.queue.append((200, {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": reason}]}))

    state.reply = reply
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(gemini, "http_client", lambda timeout: httpx.AsyncClient(transport=httpx.MockTransport(handle)))
    return state


def test_gemini_check_needs_no_source_but_never_invents_one(google):
    google.reply(answer(source_urls=["https://made-up.example/"]).text)
    body = check().json()
    assert body["verdict"] == "correct" and body["sources"] == []
    assert len(google.calls) == 1


def test_gemini_wrong_keeps_precise_fix(google):
    fix = {"wrong": "1899", "right": "1889", "kind": "fact"}
    google.reply(answer(verdict="wrong", correction="The tower opened in 1889.", fixes=[fix], source_urls=[]).text)
    assert check().json()["fixes"] == [fix]


@pytest.mark.parametrize("verdict", ["correct", "unsure"])
def test_spelling_fixes_only_when_proofreading(google, verdict):
    fix = {"wrong": "openned", "right": "opened", "kind": "language"}
    text = "The tower openned in 1889."
    for proofread, expected in ((True, [fix]), (False, [])):
        google.reply(answer(verdict=verdict, fixes=[fix, {"wrong": "absent", "right": "x"}]).text)
        body = client.post("/api/check", json={"text": text, "proofread": proofread}).json()
        assert body["verdict"] == verdict and body["fixes"] == expected
        assert ("proofread" in google.calls[-1]["systemInstruction"]["parts"][0]["text"]) == proofread


@pytest.mark.parametrize(
    ("action", "option", "expected"),
    [
        ("summarise", {"length": "short"}, server.LENGTHS["short"]),
        ("rewrite", {"tone": "friendly"}, server.TONES["friendly"]),
        ("expand", {"depth": "in-depth"}, server.DEPTHS["in-depth"]),
    ],
)
def test_writing_options_reach_the_prompt(google, action, option, expected):
    google.reply("Done.")
    assert client.post(f"/api/{action}", json={"text": "Note."} | option).json() == {"text": "Done."}
    assert expected in google.calls[0]["systemInstruction"]["parts"][0]["text"]


def test_opinions_are_flagged(google):
    google.reply(answer(verdict="unsure", checkable=False).text)
    assert check().json()["checkable"] is False


def test_prettify(google):
    google.reply("# Tower\n- **1889**")
    assert client.post("/api/prettify", json={"text": "tower 1889"}).json() == {"text": "# Tower\n- **1889**"}


@pytest.mark.parametrize(
    ("reply", "expected"),
    [("Who tells Frankenstein", "Who tells Frankenstein"), ('# "Who tells it."\nMore', "Who tells it"), ("Who tells it?", "Who tells it?")],
)
def test_heading_is_one_plain_line(google, reply, expected):
    google.reply(reply)
    assert client.post("/api/heading", json={"text": "A note."}).json() == {"text": expected}


def test_empty_heading_is_an_error(google):
    google.reply("##")
    assert client.post("/api/heading", json={"text": "A note."}).status_code == 502


def test_gemini_unreadable_verdict_is_an_error(google):
    google.reply("not json")
    assert check().status_code == 502


@pytest.mark.parametrize(("status", "expected"), [(429, 429), (403, 503), (503, 503), (500, 502)])
def test_gemini_errors(google, status, expected):
    google.queue.append((status, {"error": {}}))
    assert client.post("/api/summarise", json={"text": "Long."}).status_code == expected


def test_gemini_blocked_and_cut_off(google):
    google.queue.append((200, {"promptFeedback": {"blockReason": "SAFETY"}}))
    google.reply("Half", reason="MAX_TOKENS")
    assert client.post("/api/summarise", json={"text": "Long."}).status_code == 422
    assert client.post("/api/summarise", json={"text": "Long."}).status_code == 502


def test_gemini_rewrite(google):
    google.reply(" Clear. ")
    assert client.post("/api/rewrite", json={"text": "Unclear."}).json() == {"text": "Clear."}


# --- Checking several sentences at once ---


def check_sentences(*sentences, **options):
    return client.post("/api/check-sentences", json={"sentences": sentences} | options)


def entry(number, **overrides):
    return json.loads(answer(**overrides).text) | {"sentence": number}


def test_sentences_get_their_own_results_in_order(google):
    fix = {"wrong": "1899", "right": "1889", "kind": "fact"}
    wrong = entry(2, verdict="wrong", correction="It opened in 1889.", fixes=[fix])
    google.reply(json.dumps({"results": [wrong, entry(1)]}))
    results = check_sentences("Paris is in France.", "It opened in 1899.").json()["results"]
    assert [r["verdict"] for r in results] == ["correct", "wrong"]
    assert results[1]["fixes"] == [fix]
    assert len(google.calls) == 1


def test_bad_entries_only_cost_their_own_sentence(google):
    entries = [entry(1), entry(1, verdict="wrong"), entry(9), {"sentence": 2, "verdict": "maybe"}]
    google.reply(json.dumps({"results": entries}))
    results = check_sentences("Paris is in France.", "It opened in 1889.").json()["results"]
    assert results[0]["verdict"] == "correct" and results[1] is None


@pytest.mark.parametrize("reply", ["not json", "{}", '{"results": [1]}'])
def test_unreadable_sentence_results_are_an_error(google, reply):
    google.reply(reply)
    assert check_sentences("Paris is in France.").status_code == 502


def test_sentences_with_claude_keep_sources(claude):
    claude.reply(search([PAGE]), NS(type="text", text=json.dumps({"results": [entry(1)]})))
    assert check_sentences("It opened in 1889.").json()["results"][0]["sources"][0]["url"] == PAGE.url
