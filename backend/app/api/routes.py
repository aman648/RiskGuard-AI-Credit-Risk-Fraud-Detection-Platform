from flask import Blueprint, request, jsonify, current_app
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity, get_jwt
from sqlalchemy import func
from ..extensions import db
from ..models import User, Customer, Transaction, LoanApplication, FraudPrediction, CreditPrediction, Alert, AuditLog
from ..services.risk_policy import classify

auth_bp = Blueprint("auth", __name__)
customers_bp = Blueprint("customers", __name__)
transactions_bp = Blueprint("transactions", __name__)
fraud_bp = Blueprint("fraud", __name__)
credit_bp = Blueprint("credit", __name__)
alerts_bp = Blueprint("alerts", __name__)
dashboard_bp = Blueprint("dashboard", __name__)

def body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}

def admin_required():
    return get_jwt().get("role") == "admin"

@auth_bp.post("/auth/register")
def register():
    data = body()
    email, password, name = data.get("email"), data.get("password"), data.get("full_name")
    if not email or not password or not name:
        return jsonify({"error": "email, password and full_name are required"}), 400
    if len(password) < 10:
        return jsonify({"error": "password must be at least 10 characters"}), 400
    if User.query.filter_by(email=email.lower().strip()).first():
        return jsonify({"error": "email already registered"}), 409
    # Public registration intentionally creates analyst accounts only.
    user = User(email=email.lower().strip(), full_name=name.strip(), role="analyst")
    user.set_password(password)
    db.session.add(user)
    db.session.commit()
    return jsonify({"user": user.to_dict()}), 201

@auth_bp.post("/auth/login")
def login():
    data = body()
    user = User.query.filter_by(email=(data.get("email") or "").lower().strip()).first()
    if not user or not user.check_password(data.get("password") or ""):
        return jsonify({"error": "invalid email or password"}), 401
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role, "email": user.email})
    return jsonify({"access_token": token, "token_type": "Bearer", "user": user.to_dict()})

@auth_bp.get("/auth/me")
@jwt_required()
def me():
    user = db.session.get(User, int(get_jwt_identity()))
    if not user:
        return jsonify({"error": "user not found"}), 404
    return jsonify({"user": user.to_dict()})

@customers_bp.post("/customers")
@jwt_required()
def create_customer():
    data = body()
    if not data.get("full_name"):
        return jsonify({"error": "full_name is required"}), 400
    customer = Customer(full_name=data["full_name"], email=data.get("email"), external_ref=data.get("external_ref"))
    db.session.add(customer); db.session.commit()
    return jsonify({"customer": customer.to_dict()}), 201

@customers_bp.get("/customers")
@jwt_required()
def list_customers():
    page = max(request.args.get("page", 1, type=int), 1)
    items = Customer.query.order_by(Customer.id.desc()).paginate(page=page, per_page=25, error_out=False)
    return jsonify({"items": [x.to_dict() for x in items.items], "page": page, "pages": items.pages, "total": items.total})

@transactions_bp.post("/transactions")
@jwt_required()
def create_transaction():
    data = body()
    if not isinstance(data.get("payload"), dict) or data.get("amount") is None:
        return jsonify({"error": "amount and payload object are required"}), 400
    try:
        amount = float(data["amount"])
        if amount < 0: raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "amount must be a non-negative number"}), 400
    tx = Transaction(customer_id=data.get("customer_id"), amount=amount, currency=data.get("currency", "INR"), payload=data["payload"])
    db.session.add(tx); db.session.commit()
    return jsonify({"transaction": tx.to_dict()}), 201

@transactions_bp.get("/transactions")
@jwt_required()
def list_transactions():
    page = max(request.args.get("page", 1, type=int), 1)
    items = Transaction.query.order_by(Transaction.id.desc()).paginate(page=page, per_page=25, error_out=False)
    return jsonify({"items": [x.to_dict() for x in items.items], "page": page, "pages": items.pages, "total": items.total})

@fraud_bp.post("/fraud/predict")
@jwt_required()
def fraud_predict():
    data = body()
    features = data.get("features", data)
    if not isinstance(features, dict):
        return jsonify({"error": "provide a JSON object of model features"}), 400
    try:
        probability = current_app.extensions["riskguard_models"].predict_probability("fraud", features)
    except RuntimeError as exc:
        return jsonify({"error": "model_unavailable", "message": str(exc)}), 503
    except Exception as exc:
        return jsonify({"error": "prediction_failed", "message": str(exc)}), 422
    level, decision = classify(probability, 0.01, 0.50)
    prediction = FraudPrediction(transaction_id=data.get("transaction_id"), probability=probability, risk_level=level, decision=decision, model_version="fraud-v1")
    db.session.add(prediction)
    if level == "HIGH":
        db.session.add(Alert(alert_type="fraud", message=f"High-risk fraud prediction #{prediction.id or 'new'}", fraud_prediction=prediction))
    db.session.commit()
    return jsonify(prediction.to_dict()), 200

@credit_bp.post("/credit/predict")
@jwt_required()
def credit_predict():
    data = body()
    features = data.get("features", data)
    if not isinstance(features, dict):
        return jsonify({"error": "provide a JSON object of model features"}), 400
    try:
        probability = current_app.extensions["riskguard_models"].predict_probability("credit", features)
    except RuntimeError as exc:
        return jsonify({"error": "model_unavailable", "message": str(exc)}), 503
    except Exception as exc:
        return jsonify({"error": "prediction_failed", "message": str(exc)}), 422
    level, decision = classify(probability, 0.10, 0.30)
    prediction = CreditPrediction(application_id=data.get("application_id"), probability=probability, risk_level=level, decision=decision, model_version="credit-v1")
    db.session.add(prediction)
    if level == "HIGH":
        db.session.add(Alert(alert_type="credit", message="High-risk credit prediction requires review", credit_prediction=prediction))
    db.session.commit()
    return jsonify(prediction.to_dict()), 200

@alerts_bp.get("/alerts")
@jwt_required()
def list_alerts():
    items = Alert.query.order_by(Alert.id.desc()).limit(100).all()
    return jsonify({"items": [x.to_dict() for x in items]})

@alerts_bp.patch("/alerts/<int:alert_id>")
@jwt_required()
def update_alert(alert_id):
    alert = db.session.get(Alert, alert_id)
    if not alert: return jsonify({"error": "alert not found"}), 404
    status = body().get("status")
    if status not in ("open", "reviewing", "resolved", "dismissed"):
        return jsonify({"error": "invalid status"}), 400
    alert.status = status
    db.session.add(AuditLog(user_id=int(get_jwt_identity()), action="alert_status_updated", resource_type="alert", resource_id=str(alert.id)))
    db.session.commit()
    return jsonify({"alert": alert.to_dict()})

@dashboard_bp.get("/dashboard/stats")
@jwt_required()
def dashboard_stats():
    return jsonify({
        "customers": db.session.query(func.count(Customer.id)).scalar(),
        "transactions": db.session.query(func.count(Transaction.id)).scalar(),
        "fraud_predictions": db.session.query(func.count(FraudPrediction.id)).scalar(),
        "credit_predictions": db.session.query(func.count(CreditPrediction.id)).scalar(),
        "open_alerts": db.session.query(func.count(Alert.id)).filter(Alert.status == "open").scalar()
    })
