def test_logged_in_user_can_read_their_own_profile(client, login):
    headers = login("nurse")

    profile = client.get("/api/auth/me", headers=headers).json()

    assert profile["username"] == "nurse-user"
    assert profile["role"] == "nurse"


def test_wrong_password_is_rejected(client, login):
    login("nurse")

    response = client.post(
        "/api/auth/login",
        data={"username": "nurse-user", "password": "not-the-password"},
    )

    assert response.status_code == 401
