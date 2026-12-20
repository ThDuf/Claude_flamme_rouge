import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from online.server import Api, make_handler
from online.suivi import Suivi, device

IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"
DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"


def test_device_from_the_browser():
    assert device(IPHONE) == "téléphone"
    assert device("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36") == "téléphone"
    assert device("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)") == "tablette"
    assert device(DESKTOP) == "ordinateur"
    assert device("") == "inconnu"


def test_the_ip_address_is_never_kept():
    suivi = Suivi(salt="sel", echo=False)
    row = suivi.note("création", {"ip": "203.0.113.7", "agent": IPHONE}, nom="Alice")
    assert "203.0.113.7" not in json.dumps(row)
    assert row["visiteur"] == suivi.visitor("203.0.113.7") != Suivi(salt="autre", echo=False).visitor("203.0.113.7")
    assert row["appareil"] == "téléphone" and row["nom"] == "Alice" and row["evenement"] == "création"


def test_events_go_to_the_sheet_and_a_failure_never_stops_the_game():
    sent = []

    def send(url, data):
        sent.append((url, json.loads(data)))
        if len(sent) == 1:
            raise OSError("tableur injoignable")

    suivi = Suivi(url="https://script.example/exec", salt="sel", send=send, echo=False)
    api = Api(suivi=suivi)
    code = api.handle("POST", "/api/create", {}, {"name": "Alice"})["code"]
    api.handle("POST", "/api/join", {}, {"code": code, "name": "Bob"})
    suivi.wait_sent()
    assert [row["evenement"] for _, row in sent] == ["création", "rejoint"]
    assert all(url == "https://script.example/exec" for url, _ in sent)
    assert len(suivi.last()) == 2  # le premier envoi a échoué, l'événement reste en mémoire


def get(port, path):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}") as r:
            return r.status, r.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, ""


def test_stats_page_needs_its_password():
    api = Api(suivi=Suivi(salt="sel", stats_key="motdepasse", echo=False))
    api.handle("POST", "/api/create", {}, {"name": "Alice"}, {"ip": "198.51.100.2", "agent": DESKTOP})
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        port = server.server_address[1]
        assert get(port, "/stats")[0] == 404
        assert get(port, "/stats?cle=faux")[0] == 404
        status, page = get(port, "/stats?cle=motdepasse")
        assert status == 200 and "Alice" in page and "création" in page and "198.51.100.2" not in page
    finally:
        server.shutdown()
        server.server_close()


def test_no_stats_page_without_a_password_set():
    assert not Suivi(echo=False).allows("")
    assert not Suivi(echo=False).allows("nimportequoi")


def test_chat_messages_are_kept():
    suivi = Suivi(salt="sel", echo=False)
    api = Api(suivi=suivi)
    created = api.handle("POST", "/api/create", {}, {"name": "Alice"})
    api.handle("POST", "/api/chat", {}, {"code": created["code"], "token": created["token"], "text": "  bonne   course !"})
    row = suivi.last(1)[0]
    assert row["evenement"] == "chat" and row["nom"] == "Alice" and row["message"] == "bonne course !"
    assert row["partie"] == created["code"]


def test_settings_from_render_ignore_stray_spaces(monkeypatch):
    monkeypatch.setenv("STATS_CLE", " suivi\n")
    monkeypatch.setenv("SUIVI_SEL", "sel ")
    monkeypatch.delenv("SUIVI_URL", raising=False)
    suivi = Suivi.from_env()
    assert suivi.allows("suivi") and suivi.allows("suivi ") and not suivi.allows("Suivi")
    assert suivi.status() == {"tableur": False, "stats": True, "sel": True}
    assert Api(suivi=suivi).handle("GET", "/api/info", {}, {})["suivi"] == suivi.status()
