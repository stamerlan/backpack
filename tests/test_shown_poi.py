from backpack.model import Document, SetShownPoi


def test_only_markers_are_shown_at_first() -> None:
    assert Document().shown_poi == ("markers",)
    assert Document.from_dict({"title": "Rome"}).shown_poi == ("markers",)


def test_what_is_shown_is_saved_with_the_trip() -> None:
    doc = Document()
    with doc.edit(None) as ed:
        ed.apply(SetShownPoi(("parking", "water")))
    assert doc.has_edits
    d = doc.to_dict()
    assert d["shown_poi"] == ["parking", "water"]
    assert Document.from_dict(d).shown_poi == ("parking", "water")
