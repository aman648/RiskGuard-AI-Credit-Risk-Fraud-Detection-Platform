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
    from app.models import Customer, CreditPrediction, PredictionRun

    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    app.extensions["riskguard_models"].predict_probability = lambda _model, _features: 0.22

    response = client.post("/api/v1/credit/predict", headers=headers, json={
        "customer_name": "Jordan Lee",
        "customer_email": "jordan@example.com",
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
    assert response.json["features"]["loan_percent_income"] == 0.15

    history = client.get("/api/v1/credit/history", headers=headers)
    assert history.status_code == 200
    assert history.json["total"] == 1
    assert history.json["items"][0]["customer_name"] == "Jordan Lee"
    assert history.json["items"][0]["features"]["loan_amnt"] == 12000

    with app.app_context():
        customer = Customer.query.filter_by(full_name="Jordan Lee").first()
        assert Customer.query.filter_by(full_name="Jordan Lee").count() == 1
        assert customer.email == "jordan@example.com"
        assert CreditPrediction.query.filter_by(customer_name="Jordan Lee").count() == 1

    customer_loans = client.get(f"/api/v1/customers/{customer.id}/loans", headers=headers)
    assert customer_loans.status_code == 200
    assert customer_loans.json["total"] == 1
    assert customer_loans.json["items"][0]["loan_amount"] == 12000
    assert customer_loans.json["items"][0]["record_type"] == "credit_assessment"

    prediction_id = history.json["items"][0]["id"]
    deleted = client.delete(f"/api/v1/credit/predictions/{prediction_id}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json["deleted"] is True

    history_after_delete = client.get("/api/v1/credit/history?manual=true", headers=headers)
    assert history_after_delete.status_code == 200
    assert history_after_delete.json["total"] == 0

    with app.app_context():
        run = PredictionRun(user_id=1, model_type="credit", file_name="batch.csv", total_rows=1, successful_rows=1, failed_rows=0)
        db.session.add(run)
        db.session.flush()
        db.session.add_all([
            CreditPrediction(user_id=1, customer_name="Taylor One", features={"loan_amnt": 1000}, probability=0.12, risk_level="LOW", decision="APPROVE", model_version="test"),
            CreditPrediction(user_id=1, customer_name="Taylor Two", features={"loan_amnt": 2000}, probability=0.42, risk_level="HIGH", decision="REVIEW", model_version="test"),
            CreditPrediction(user_id=1, run_id=run.id, customer_name="Batch Customer", features={"loan_amnt": 3000}, probability=0.2, risk_level="MEDIUM", decision="REVIEW", model_version="test"),
        ])
        db.session.commit()

    bulk_history = client.get("/api/v1/credit/history?manual=true", headers=headers)
    selected_ids = [item["id"] for item in bulk_history.json["items"]]
    bulk_delete = client.post("/api/v1/credit/predictions/delete-selected", headers=headers, json={"ids": selected_ids})
    assert bulk_delete.status_code == 200
    assert bulk_delete.json["deleted"] == 2
    assert client.get("/api/v1/credit/history?manual=true", headers=headers).json["total"] == 0
    remaining = client.get("/api/v1/credit/history", headers=headers)
    assert remaining.json["total"] == 1
    assert remaining.json["items"][0]["customer_name"] == "Batch Customer"

def test_fraud_alert_is_visible_and_reviewable(client, app):
    from app.extensions import db
    from app.models import Alert, CreditPrediction, FraudPrediction

    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    with app.app_context():
        prediction = FraudPrediction(user_id=1, features={"Amount": 200}, probability=0.8, risk_level="HIGH", decision="REVIEW", model_version="test")
        db.session.add(prediction)
        db.session.flush()
        alert = Alert(alert_type="fraud", message="High-risk test transaction", fraud_prediction=prediction)
        db.session.add(alert)
        credit_prediction = CreditPrediction(user_id=1, customer_name="Credit Customer", features={"loan_amnt": 5000}, probability=0.9, risk_level="HIGH", decision="REVIEW", model_version="test")
        db.session.add(credit_prediction)
        db.session.flush()
        db.session.add(Alert(alert_type="credit", message="High-risk loan assessment", credit_prediction=credit_prediction))
        db.session.commit()
        alert_id = alert.id

    response = client.get("/api/v1/alerts", headers=headers)
    assert response.status_code == 200
    assert len(response.json["items"]) == 1
    assert response.json["items"][0]["title"] == "Transaction fraud alert"
    assert response.json["items"][0]["source"] == "Manual transaction check"
    assert response.json["items"][0]["severity"] == "HIGH"
    assert response.json["items"][0]["probability"] == 0.8

    dashboard = client.get("/api/v1/dashboard/stats", headers=headers)
    assert dashboard.status_code == 200
    assert dashboard.json["total_transactions"] == 1
    assert len(dashboard.json["recent_alerts"]) == 1
    assert dashboard.json["recent_alerts"][0]["title"] == "Transaction fraud alert"

    response = client.patch(f"/api/v1/alerts/{alert_id}", headers=headers, json={"status":"reviewed"})
    assert response.status_code == 200

def test_credit_file_row_calculates_ratio_and_saves_email(client, app):
    from app.extensions import db
    from app.models import Customer, CreditPrediction

    client.post("/api/v1/auth/register", json={"email":"analyst@example.com","password":"StrongPassword123","full_name":"Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email":"analyst@example.com","password":"StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    app.extensions["riskguard_models"].predict_probability = lambda _model, features: 0.15 if features["loan_percent_income"] == 0.2 else 0.99

    response = client.post("/api/v1/prediction-runs/credit", headers=headers, json={
        "file_name": "credit.csv",
        "rows": [{
            "customer_name": "Morgan Reed",
            "customer_email": "morgan@example.com",
            "features": {
                "person_income": 60000,
                "person_emp_length": 4,
                "loan_amnt": 12000,
                "cb_person_cred_hist_length": 7,
                "person_home_ownership": "RENT",
                "loan_intent": "PERSONAL",
                "cb_person_default_on_file": "N",
            },
        }],
    })
    assert response.status_code == 201
    assert response.json["run"]["successful_rows"] == 1
    with app.app_context():
        customer = Customer.query.filter_by(full_name="Morgan Reed").first()
        prediction = CreditPrediction.query.filter_by(customer_name="Morgan Reed").first()
        assert customer.email == "morgan@example.com"
        assert prediction.features["loan_percent_income"] == 0.2

def test_delete_prediction_run_removes_owned_run_results_and_alerts(client, app):
    from app.extensions import db
    from app.models import Alert, CreditPrediction, FraudPrediction, PredictionRun, PredictionRunItem

    client.post("/api/v1/auth/register", json={"email": "analyst@example.com", "password": "StrongPassword123", "full_name": "Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email": "analyst@example.com", "password": "StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    with app.app_context():
        run = PredictionRun(user_id=1, model_type="fraud", file_name="transactions.csv", total_rows=1, successful_rows=1, failed_rows=0)
        db.session.add(run)
        db.session.flush()
        prediction = FraudPrediction(user_id=1, run_id=run.id, features={"Amount": 100}, probability=0.9, risk_level="HIGH", decision="REVIEW", model_version="test")
        db.session.add(prediction)
        db.session.add(PredictionRunItem(run_id=run.id, row_number=1, features={"Amount": 100}, probability=0.9, risk_level="HIGH", decision="REVIEW"))
        db.session.flush()
        db.session.add(Alert(alert_type="fraud", message="Test high-risk fraud", fraud_prediction=prediction))
        db.session.commit()
        run_id = run.id

    response = client.delete(f"/api/v1/prediction-runs/{run_id}", headers=headers)
    assert response.status_code == 200
    assert response.json["deleted"] is True
    with app.app_context():
        assert db.session.get(PredictionRun, run_id) is None
        assert PredictionRunItem.query.filter_by(run_id=run_id).count() == 0
        assert FraudPrediction.query.filter_by(run_id=run_id).count() == 0
        assert Alert.query.filter_by(alert_type="fraud").count() == 0

def test_cannot_delete_another_users_prediction_run(client, app):
    from app.extensions import db
    from app.models import PredictionRun

    client.post("/api/v1/auth/register", json={"email": "analyst@example.com", "password": "StrongPassword123", "full_name": "Owner"})
    owner_token = client.post("/api/v1/auth/login", json={"email": "analyst@example.com", "password": "StrongPassword123"}).json["access_token"]
    client.post("/api/v1/auth/register", json={"email": "other@example.com", "password": "StrongPassword123", "full_name": "Other"})
    other_token = client.post("/api/v1/auth/login", json={"email": "other@example.com", "password": "StrongPassword123"}).json["access_token"]
    with app.app_context():
        run = PredictionRun(user_id=1, model_type="fraud", file_name="private.csv", total_rows=0, successful_rows=0, failed_rows=0)
        db.session.add(run)
        db.session.commit()
        run_id = run.id

    response = client.delete(f"/api/v1/prediction-runs/{run_id}", headers={"Authorization": f"Bearer {other_token}"})
    assert response.status_code == 404
    assert client.get(f"/api/v1/prediction-runs/{run_id}", headers={"Authorization": f"Bearer {owner_token}"}).status_code == 200

def test_delete_credit_run_removes_orphan_customer_but_preserves_shared_customer(client, app):
    from app.extensions import db
    from app.models import CreditPrediction, Customer, PredictionRun

    client.post("/api/v1/auth/register", json={"email": "analyst@example.com", "password": "StrongPassword123", "full_name": "Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email": "analyst@example.com", "password": "StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    with app.app_context():
        orphan_run = PredictionRun(user_id=1, model_type="credit", file_name="orphan.csv", total_rows=1, successful_rows=1, failed_rows=0)
        shared_run = PredictionRun(user_id=1, model_type="credit", file_name="shared.csv", total_rows=1, successful_rows=1, failed_rows=0)
        db.session.add_all([orphan_run, shared_run])
        db.session.flush()
        orphan_customer = Customer(full_name="Run Only Customer", external_ref="csv:run-only-customer")
        shared_customer = Customer(full_name="Shared Customer", external_ref="csv:shared-customer")
        db.session.add_all([orphan_customer, shared_customer])
        db.session.flush()
        db.session.add_all([
            CreditPrediction(user_id=1, run_id=orphan_run.id, customer_name="Run Only Customer", features={"loan_amnt": 1000}, probability=0.2, risk_level="LOW", decision="APPROVE", model_version="test"),
            CreditPrediction(user_id=1, run_id=shared_run.id, customer_name="Shared Customer", features={"loan_amnt": 2000}, probability=0.2, risk_level="LOW", decision="APPROVE", model_version="test"),
            CreditPrediction(user_id=1, customer_name="Shared Customer", features={"loan_amnt": 3000}, probability=0.3, risk_level="MEDIUM", decision="REVIEW", model_version="test"),
        ])
        db.session.commit()
        orphan_run_id = orphan_run.id
        shared_run_id = shared_run.id

    assert client.delete(f"/api/v1/prediction-runs/{orphan_run_id}", headers=headers).status_code == 200
    assert client.delete(f"/api/v1/prediction-runs/{shared_run_id}", headers=headers).status_code == 200

    with app.app_context():
        assert Customer.query.filter_by(full_name="Run Only Customer").first() is None
        assert Customer.query.filter_by(full_name="Shared Customer").first() is not None

def test_delete_all_customers(client, app):
    from app.extensions import db
    from app.models import Customer, LoanApplication, Transaction

    client.post("/api/v1/auth/register", json={"email": "analyst@example.com", "password": "StrongPassword123", "full_name": "Test Analyst"})
    token = client.post("/api/v1/auth/login", json={"email": "analyst@example.com", "password": "StrongPassword123"}).json["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    with app.app_context():
        customer = Customer(full_name="Delete Me", email="delete@example.com")
        db.session.add(customer)
        db.session.flush()
        db.session.add(Transaction(customer_id=customer.id, amount=500, payload={"source": "test"}))
        db.session.add(LoanApplication(customer_id=customer.id, loan_amount=5000, payload={"loan": "test"}))
        db.session.commit()

    response = client.delete("/api/v1/customers", headers=headers)
    assert response.status_code == 200
    assert response.json["deleted"] == 1

    with app.app_context():
        assert Customer.query.count() == 0
        assert Transaction.query.filter(Transaction.customer_id.is_(None)).count() == 1
        assert LoanApplication.query.filter(LoanApplication.customer_id.is_(None)).count() == 1
