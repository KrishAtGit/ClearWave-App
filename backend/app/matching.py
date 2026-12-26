from dataclasses import dataclass, field
from typing import Protocol

@dataclass(frozen=True)
class SongMatch:
    title: str
    artists: list[str]
    album: str | None = None
    label: str | None = None
    release_date: str | None = None
    isrc: str | None = None
    score: int = 0
    offset_seconds: float | None = None
    spotify_track_id: str | None = None
    youtube_video_id: str | None = None
    # dataclass calls it everytime a new object is created 
    composers: list[str] = field(default_factory=list)

class MatcherError(Exception):
    """----"""

class Matcher(Protocol):
    async def find_matches(self, audio: bytes) -> list[SongMatch]: ...
    async def close(self) -> None: ...

class FakeMatcher:
    # this returns the same made-up songs everytime, so dev and tests never call the acrcloud
    async def find_matches(self, audio: bytes) -> list[SongMatch]:
        return[
            SongMatch(
                title="Midnight Placeholder",
                artists=["The Test Tones"],
                album="Sine Language",
                label="Fixture Records",
                release_date="2019-03-08",
                isrc="ZZFAK1900001",
                score=96,
                offset_seconds=29.1,
                composers=["A. Sample", "B. Example"],

            ),
            SongMatch(
                title="Loop Theory",
                artists=["DJ Placeholder", "MC Sample"],
                album=None,
                label="Demo Music Group",
                release_date="2022-09-30",
                isrc="ZZFAK2200002",
                score=81,
                offset_seconds=12.0,
            )
        ]
    async def close(self) -> None: ...