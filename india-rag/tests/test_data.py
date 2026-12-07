"""Name and indicator resolution: the fuzzy layer every tool depends on."""


def test_state_aliases(data):
    assert data.resolve_state("UP") == "Uttar Pradesh"
    assert data.resolve_state("orissa") == "Odisha"
    assert data.resolve_state("Atlantis") is None


def test_indicator_aliases(data):
    assert data.resolve_indicator("stunting") == "children_under_5_years_who_are_stunted"
    assert data.resolve_indicator("IMR") == "infant_mortality_rate"
    assert data.find_indicators("correlation between women's literacy and stunting") == [
        "women_who_are_literate", "children_under_5_years_who_are_stunted"]


def test_mentions(data):
    m = data.mentions("Did Ujjwala help Araria district in Bihar?")
    assert "Bihar" in m["state"] and "ujjwala" in m["scheme"]
    assert ("Araria", "Bihar") in m["district"]
