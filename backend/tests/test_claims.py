from urllib.parse import urlsplit
from httpx import AsyncClient
from app.security import SESSION_COOKIE
from app.storage import MemoryAudioStore
from tests.conftest import FakeMailer
import pytest
from sqlalchemy import select, update
from app.jobs import fail_interrupted_claims
from app.matching import FakeMatcher, MatcherError, SongMatch
from app.models import Claim, Proposal

# The smallest valid-looking WAV header: enough for the server to recognise it as audio.
WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 64


async def sign_in(client: AsyncClient, mailer: FakeMailer, email: str) -> str:
    """Signs in as `email` and returns the session cookie, so tests can switch between users."""
    client.cookies.clear()
    await client.post("/api/auth/request-link", json={"email": email})
    link = urlsplit(mailer.links[-1])
    await client.get(f"{link.path}?{link.query}")
    return client.cookies[SESSION_COOKIE]


async def upload(client: AsyncClient, data: bytes = WAV, title: str = "Dusty loop", name: str = "loop.wav"):
    return await client.post("/api/claims", data={"title": title}, files={"file": (name, data, "audio/wav")})


async def test_upload_and_list(client: AsyncClient, mailer: FakeMailer, store: MemoryAudioStore) -> None:
    await sign_in(client, mailer, "a@example.com")
    response = await upload(client)
    assert response.status_code == 201
    claim = response.json()
    assert claim["title"] == "Dusty loop"
    assert claim["status"] == "uploaded"
    assert claim["size_bytes"] == len(WAV)

    # Stored under a name we chose, not the uploaded filename.
    [key] = store.files
    assert key.endswith(f"/{claim['id']}.wav")

    listed = (await client.get("/api/claims")).json()
    assert [c["id"] for c in listed] == [claim["id"]]

    detail = (await client.get(f"/api/claims/{claim['id']}")).json()
    assert detail["audio_url"].startswith("https://storage.test/")


async def test_rejects_files_that_are_not_audio(client: AsyncClient, mailer: FakeMailer, store: MemoryAudioStore) -> None:
    await sign_in(client, mailer, "a@example.com")
    # A text file renamed to .wav is still rejected: the content is checked, not the name.
    response = await upload(client, data=b"just some text, not audio", name="fake.wav")
    assert response.status_code == 415
    assert store.files == {}


async def test_rejects_files_that_are_too_big(client: AsyncClient, mailer: FakeMailer, store: MemoryAudioStore) -> None:
    await sign_in(client, mailer, "a@example.com")
    client._transport.app.state.settings.max_upload_mb = 1  # type: ignore[attr-defined]
    response = await upload(client, data=WAV + b"\x00" * (1024 * 1024))
    assert response.status_code == 413
    assert store.files == {}


async def test_users_only_see_their_own_claims(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]

    await sign_in(client, mailer, "b@example.com")
    assert (await client.get("/api/claims")).json() == []
    # Someone else's claim looks exactly like one that doesn't exist.
    assert (await client.get(f"/api/claims/{claim_id}")).status_code == 404
    assert (await client.delete(f"/api/claims/{claim_id}")).status_code == 404


async def test_delete_removes_the_claim_and_its_file(
    client: AsyncClient, mailer: FakeMailer, store: MemoryAudioStore
) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]

    assert (await client.delete(f"/api/claims/{claim_id}")).status_code == 204
    assert store.files == {}
    assert (await client.get(f"/api/claims/{claim_id}")).status_code == 404


async def test_claims_need_sign_in(client: AsyncClient) -> None:
    assert (await client.get("/api/claims")).status_code == 401
    assert (await upload(client)).status_code == 401

async def test_upload_runs_matching(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "wow@example.com")
    claim = (await upload(client)).json
    [listed] = (await client.get("/api/claims")).json()
    assert listed["status"] == "matched"

async def test_failed_matching_marks_the_claim_failed(
        client: AsyncClient,
        mailer: FakeMailer,
        matcher: FakeMatcher,
        monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken(audio: bytes) -> list:
        raise MatcherError("SERVICE DOWN")

    monkeypatch.setattr(matcher, "find_matches", broken)
    await sign_in(client, mailer, "wow@example.com")
    await upload(client)

    [listed] = (await client.get("/api/claims")).json()
    assert listed["status"] == "failed"

async def test_claim_detail_includes_matches_best_first(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]

    detail = (await client.get(f"/api/claims/{claim_id}")).json()

    # the fake matcher returns two songs
    assert len(detail["matches"]) == 2
    scores = [match["score"] for match in detail["matches"]]
    assert scores == sorted(scores, reverse=True)
    for match in detail["matches"]:
        assert match["title"]
        assert match["artists"]
        assert "claim_id" not in match

async def test_user_can_set_an_estimate_on_their_match(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    detail = (await client.get(f"/api/claims/{claim_id}")).json()
    match_id = detail["matches"][0]["id"]
    assert detail["payout_per_stream"] == 0.004
    assert detail["matches"][0]["estimated_value"] is None

    response = await client.patch(
        f"/api/claims/{claim_id}/matches/{match_id}",
        json={"streams": 1_000_000, "share_percent": 50},
    )
    assert response.status_code == 200
    # 1,000,000 x 0.004 x 50% = 2000
    assert response.json()["estimated_value"] == 2000.0

    # saved: opening the claim again shows the same estimate
    detail = (await client.get(f"/api/claims/{claim_id}")).json()
    saved = next(m for m in detail["matches"] if m["id"] == match_id)
    assert saved["streams"] == 1_000_000


async def test_estimate_inputs_are_validated(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    match_id = (await client.get(f"/api/claims/{claim_id}")).json()["matches"][0]["id"]

    url = f"/api/claims/{claim_id}/matches/{match_id}"
    assert (await client.patch(url, json={"streams": -5, "share_percent": 10})).status_code == 422
    assert (await client.patch(url, json={"streams": 100, "share_percent": 150})).status_code == 422


async def test_cannot_edit_another_users_match(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    match_id = (await client.get(f"/api/claims/{claim_id}")).json()["matches"][0]["id"]

    await sign_in(client, mailer, "b@example.com")
    response = await client.patch(
        f"/api/claims/{claim_id}/matches/{match_id}",
        json={"streams": 1, "share_percent": 1},
    )
    assert response.status_code == 404


async def test_a_failed_search_can_be_retried(
    client: AsyncClient, mailer: FakeMailer, matcher: FakeMatcher, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def unsaveable(audio: bytes) -> list[SongMatch]:
        return [SongMatch(title=None, artists=[])]  # type: ignore[arg-type]

    await sign_in(client, mailer, "a@example.com")
    with monkeypatch.context() as patch:
        patch.setattr(matcher, "find_matches", unsaveable)
        claim_id = (await upload(client)).json()["id"]
    # the search worked but saving didn't: that is a failure too, not a claim stuck on "matching"
    assert (await client.get(f"/api/claims/{claim_id}")).json()["status"] == "failed"

    assert (await client.post(f"/api/claims/{claim_id}/match")).status_code == 202
    detail = (await client.get(f"/api/claims/{claim_id}")).json()
    assert detail["status"] == "matched"
    assert len(detail["matches"]) == 2

    # nothing left to retry
    assert (await client.post(f"/api/claims/{claim_id}/match")).status_code == 409
    await sign_in(client, mailer, "b@example.com")
    assert (await client.post(f"/api/claims/{claim_id}/match")).status_code == 404


async def test_searches_cut_off_by_a_restart_become_failed(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    cut_off = (await upload(client)).json()["id"]
    sessionmaker = client._transport.app.state.sessionmaker  # type: ignore[attr-defined]
    async with sessionmaker() as db:
        await db.execute(update(Claim).values(status="matching"))
        await db.commit()
    finished = (await upload(client)).json()["id"]

    await fail_interrupted_claims(sessionmaker)
    statuses = {c["id"]: c["status"] for c in (await client.get("/api/claims")).json()}
    assert statuses == {cut_off: "failed", finished: "matched"}


PROPOSAL = {
    "recipient_name": "Fixture Records",
    "recipient_email": "licensing@example.com",
    "amount": 2000,
    "payment_url": "https://pay.example.com/krish",
    "message": "Your song uses my sample.",
}


async def test_proposal_is_saved_marked_sent_and_deleted_with_its_claim(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    match = (await client.get(f"/api/claims/{claim_id}")).json()["matches"][0]
    assert match["proposal"] is None

    url = f"/api/claims/{claim_id}/matches/{match['id']}/proposal"
    saved = await client.put(url, json=PROPOSAL)
    assert saved.status_code == 200
    assert saved.json()["proposal"] == {**PROPOSAL, "sent_at": None}

    assert (await client.put(url, json={**PROPOSAL, "sent": True})).json()["proposal"]["sent_at"]
    detail = (await client.get(f"/api/claims/{claim_id}")).json()
    assert next(m for m in detail["matches"] if m["id"] == match["id"])["proposal"]["sent_at"]

    # changing a sent proposal makes it a draft again, and there is still only one
    edited = (await client.put(url, json={**PROPOSAL, "amount": 1500.5})).json()["proposal"]
    assert edited["amount"] == 1500.5
    assert edited["sent_at"] is None

    # updating the estimate leaves the proposal alone
    patched = await client.patch(f"/api/claims/{claim_id}/matches/{match['id']}", json={"streams": 1, "share_percent": 1})
    assert patched.json()["proposal"]["amount"] == 1500.5

    assert (await client.delete(f"/api/claims/{claim_id}")).status_code == 204
    sessionmaker = client._transport.app.state.sessionmaker  # type: ignore[attr-defined]
    async with sessionmaker() as db:
        assert (await db.scalars(select(Proposal))).all() == []


@pytest.mark.parametrize("bad", [
    {"payment_url": "javascript:alert(1)"},
    {"payment_url": "http://pay.example.com"},
    {"recipient_email": "a@example.com?bcc=b@example.com"},
    {"amount": 0},
    {"message": "   "},
])
async def test_proposal_inputs_are_validated(client: AsyncClient, mailer: FakeMailer, bad: dict) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    match_id = (await client.get(f"/api/claims/{claim_id}")).json()["matches"][0]["id"]
    response = await client.put(f"/api/claims/{claim_id}/matches/{match_id}/proposal", json={**PROPOSAL, **bad})
    assert response.status_code == 422


async def test_cannot_write_a_proposal_on_another_users_match(client: AsyncClient, mailer: FakeMailer) -> None:
    await sign_in(client, mailer, "a@example.com")
    claim_id = (await upload(client)).json()["id"]
    match_id = (await client.get(f"/api/claims/{claim_id}")).json()["matches"][0]["id"]
    await sign_in(client, mailer, "b@example.com")
    response = await client.put(f"/api/claims/{claim_id}/matches/{match_id}/proposal", json=PROPOSAL)
    assert response.status_code == 404
