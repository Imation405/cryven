from app import security


def test_password_roundtrip_and_format() -> None:
    h = security.hash_password("correct horse")
    assert h.startswith(f"scrypt${security.SCRYPT_N}$8$5$")
    assert security.verify_password("correct horse", h)
    assert not security.verify_password("correct horsE", h)
    assert security.hash_password("correct horse") != h  # соль каждый раз новая


def test_verify_password_rejects_garbage() -> None:
    assert not security.verify_password("x", None)
    assert not security.verify_password("x", "pbkdf2_sha256$1000$salt$hash")
    assert not security.verify_password("x", "scrypt$broken")
    assert not security.verify_password("x", "scrypt$abc$8$5$salt$hash")


def test_needs_rehash(monkeypatch) -> None:  # noqa: ANN001
    h = security.hash_password("pw")
    assert not security.needs_rehash(h)
    monkeypatch.setattr(security, "SCRYPT_N", security.SCRYPT_N * 2)
    assert security.needs_rehash(h)
    assert security.verify_password("pw", h)  # старые параметры по-прежнему проверяются


def test_tokens() -> None:
    a, b = security.new_token("a"), security.new_token("a")
    assert a.startswith("cva_") and len(a) > 40 and a != b
    assert security.token_hash(a) == security.token_hash(a) and len(security.token_hash(a)) == 64
