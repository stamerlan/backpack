from backpack.model import Document, SetHiddenPoi


def test_everything_is_shown_when_the_file_has_no_filter() -> None:
    assert Document.from_dict({"title": "Rome"}).hidden_poi == ()


def test_filter_is_saved_with_the_trip() -> None:
    doc = Document()
    with doc.edit(None) as ed:
        ed.apply(SetHiddenPoi(("parking", "water")))
    assert doc.has_edits
    d = doc.to_dict()
    assert d["hidden_poi"] == ["parking", "water"]
    assert Document.from_dict(d).hidden_poi == ("parking", "water")
