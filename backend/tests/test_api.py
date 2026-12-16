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

def test_manual_credit_prediction_is_saved_with_customer_name(client, app):
    from app.extensions import db
    from app.models import Customer, CreditPrediction

    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    app.extensions["riskguard_models"].predict_probability = lambda _model, _features: 0.22

    response = client.post("/api/v1/credit/predict", headers=headers, json={
        "customer_name": "Jordan Lee",
        "features": {
            "person_income": 80000,
            "person_emp_length": 5,
            "loan_amnt": 12000,
            "loan_percent_income": 0.15,
            "cb_person_cred_hist_length": 8,
            "person_home_ownership": "RENT",
            "loan_intent": "PERSONAL",
            "cb_person_default_on_file": "N",
        },
    })
    assert response.status_code == 200
    assert response.json["customer_name"] == "Jordan Lee"

    history = client.get("/api/v1/credit/history", headers=headers)
    assert history.status_code == 200
    assert history.json["total"] == 1
    assert history.json["items"][0]["customer_name"] == "Jordan Lee"
    assert history.json["items"][0]["features"]["loan_amnt"] == 12000

    with app.app_context():
        assert Customer.query.filter_by(full_name="Jordan Lee").count() == 1
        assert CreditPrediction.query.filter_by(customer_name="Jordan Lee").count() == 1

def test_fraud_alert_is_visible_and_reviewable(client, app):
    from app.extensions import db
    from app.models import Alert, FraudPrediction

    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    with app.app_context():
        prediction = FraudPrediction(user_id=1, features={"Amount": 200}, probability=0.8, risk_level="HIGH", decision="REVIEW", model_version="test")
        db.session.add(prediction)
        db.session.flush()
        alert = Alert(alert_type="fraud", message="High-risk test transaction", fraud_prediction=prediction)
        db.session.add(alert)
        db.session.commit()
        alert_id = alert.id

    response = client.get("/api/v1/alerts", headers=headers)
    assert response.status_code == 200
    assert response.json["items"][0]["severity"] == "HIGH"
    assert response.json["items"][0]["probability"] == 0.8

    response = client.patch(f"/api/v1/alerts/{alert_id}", headers=headers, json={"status":"reviewed"})
    assert response.status_code == 200
