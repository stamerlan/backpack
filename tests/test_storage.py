"""Tests for backpack.storage - files in the folders the app host gives."""
from pathlib import Path

from backpack.storage import Storage
from backpack.storage.settings import Settings


def test_settings_round_trip(tmp_path: Path) -> None:
    # neither folder exists yet, as on a first run
    data, cache = tmp_path / "data", tmp_path / "cache"
    storage = Storage(data, cache)
    try:
        assert storage.read_settings_file() == Settings()
        assert not data.exists()

        storage.settings = Settings(theme="dark")
        storage.write_settings_file()
        assert (data / "settings.json").is_file()
        assert storage.read_settings_file() == Settings(theme="dark")
        assert (cache / "poi.sqlite3").is_file()
    finally:
        storage.poi_cache.close()
