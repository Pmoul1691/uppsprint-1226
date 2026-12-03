from services.partner_hosts import partner_signin_attribution_html


def test_normal_signin_has_no_partner_attribution():
    assert partner_signin_attribution_html("https://upsprint.io/app") == ""
    assert partner_signin_attribution_html(host="fultongrace.upsprint.io.evil.net") == ""


def test_partner_signin_bridges_use_the_exact_safe_link():
    for destination in (
        "https://oneday.upsprint.io/oneday",
        "https://upsprint.io/program/example",
        "https://upsprint.io/join?program=fulton-grace",
    ):
        result = partner_signin_attribution_html(destination)
        assert 'Powered by <a href="https://upsprint.io"' in result
        assert 'target="_blank" rel="noopener noreferrer"' in result
        assert ">UpSprint.io</a>" in result
    assert partner_signin_attribution_html(host="FULTONGRACE.UPSPRINT.IO:443")
