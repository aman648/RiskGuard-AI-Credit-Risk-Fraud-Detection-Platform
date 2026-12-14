def test_health(client):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json["status"] == "ok"

def test_register_and_login(client):
    response = client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    assert response.status_code == 201
    response = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"})
    assert response.status_code == 200
    assert response.json["access_token"]

def test_customers_require_auth(client):
    response = client.get("/api/v1/customers")
    assert response.status_code == 401

def test_create_customer(client):
    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    response = client.post("/api/v1/customers", headers={"Authorization": f"Bearer {token}"}, json={"full_name":"Demo Customer"})
    assert response.status_code == 201
    assert response.json["customer"]["full_name"] == "Demo Customer"
