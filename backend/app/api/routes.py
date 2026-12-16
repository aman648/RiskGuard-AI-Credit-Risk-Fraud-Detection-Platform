from flask import Blueprint, request, jsonify, current_app
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity, get_jwt
from sqlalchemy import func, or_
from ..extensions import db
from ..models import User, Customer, Transaction, LoanApplication, FraudPrediction, CreditPrediction, Alert, AuditLog, PredictionRun, PredictionRunItem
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

def current_user_id():
    return int(get_jwt_identity())

def predict_for_run(model_type, features):
    probability = current_app.extensions["riskguard_models"].predict_probability(model_type, features)
    if model_type == "fraud":
        return probability, classify(probability, 0.01, 0.50)
    return probability, classify(probability, 0.10, 0.30)

def get_or_create_customer(name, email=None):
    normalized_name = str(name or "").strip()
    if not normalized_name:
        return None
    customer = Customer.query.filter(func.lower(Customer.full_name) == normalized_name.lower()).first()
    if customer:
        if email and not customer.email:
            customer.email = email
        return customer
    customer = Customer(full_name=normalized_name[:160], email=(str(email).strip()[:255] if email else None))
    db.session.add(customer)
    db.session.flush()
    return customer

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
    full_name = data.get("full_name") or data.get("name")
    if not full_name:
        return jsonify({"error": "full_name is required"}), 400
    customer = Customer(full_name=str(full_name).strip()[:160], email=data.get("email"), external_ref=data.get("external_ref"))
    db.session.add(customer); db.session.commit()
    return jsonify({"customer": customer.to_dict()}), 201

@customers_bp.get("/customers")
@jwt_required()
def list_customers():
    page = max(request.args.get("page", 1, type=int), 1)
    per_page = min(max(request.args.get("per_page", 100, type=int), 1), 1000)
    items = Customer.query.order_by(Customer.id.desc()).paginate(page=page, per_page=per_page, error_out=False)
    return jsonify({"items": [x.to_dict() for x in items.items], "page": page, "pages": items.pages, "per_page": per_page, "total": items.total})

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
    prediction = FraudPrediction(user_id=current_user_id(), transaction_id=data.get("transaction_id"), features=features, probability=probability, risk_level=level, decision=decision, model_version="fraud-v1")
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
    customer_name = str(data.get("customer_name") or features.get("customer_name") or "").strip()
    if not customer_name:
        return jsonify({"error": "customer_name is required"}), 400
    features = {key: value for key, value in features.items() if key != "customer_name"}
    try:
        probability = current_app.extensions["riskguard_models"].predict_probability("credit", features)
    except RuntimeError as exc:
        return jsonify({"error": "model_unavailable", "message": str(exc)}), 503
    except Exception as exc:
        return jsonify({"error": "prediction_failed", "message": str(exc)}), 422
    level, decision = classify(probability, 0.10, 0.30)
    get_or_create_customer(customer_name)
    prediction = CreditPrediction(user_id=current_user_id(), customer_name=customer_name, application_id=data.get("application_id"), features=features, probability=probability, risk_level=level, decision=decision, model_version="credit-v1")
    db.session.add(prediction)
    if level == "HIGH":
        db.session.add(Alert(alert_type="credit", message="High-risk credit prediction requires review", credit_prediction=prediction))
    db.session.commit()
    return jsonify(prediction.to_dict()), 200

@dashboard_bp.post("/prediction-runs/<model_type>")
@jwt_required()
def create_prediction_run(model_type):
    if model_type not in ("fraud", "credit"):
        return jsonify({"error": "model_type must be fraud or credit"}), 400
    data = body()
    rows = data.get("rows")
    file_name = data.get("file_name")
    if not isinstance(file_name, str) or not file_name.strip():
        return jsonify({"error": "file_name is required"}), 400
    if not isinstance(rows, list) or not rows:
        return jsonify({"error": "rows must be a non-empty array"}), 400
    if len(rows) > 5000:
        return jsonify({"error": "A run can contain at most 5000 rows"}), 413

    run = PredictionRun(
        user_id=current_user_id(),
        model_type=model_type,
        file_name=file_name.strip()[:255],
        total_rows=len(rows),
    )
    db.session.add(run)
    db.session.flush()

    for row_number, row in enumerate(rows, start=1):
        features = row.get("features") if isinstance(row, dict) else None
        if not isinstance(features, dict):
            db.session.add(PredictionRunItem(run_id=run.id, row_number=row_number, features={}, error="features must be an object"))
            run.failed_rows += 1
            continue
        try:
            customer_name = str(row.get("customer_name") or features.get("customer_name") or "").strip() if model_type == "credit" else ""
            if model_type == "credit" and not customer_name:
                raise ValueError("customer_name is required")
            features = {key: value for key, value in features.items() if key != "customer_name"}
            probability, (level, decision) = predict_for_run(model_type, features)
            item = PredictionRunItem(run_id=run.id, row_number=row_number, features=features, probability=probability, risk_level=level, decision=decision)
            db.session.add(item)
            prediction_values = {
                "user_id": run.user_id,
                "run_id": run.id,
                "features": features,
                "probability": probability,
                "risk_level": level,
                "decision": decision,
                "model_version": f"{model_type}-v1",
            }
            if model_type == "fraud":
                prediction = FraudPrediction(**prediction_values)
                db.session.add(prediction)
                if level == "HIGH":
                    db.session.add(Alert(alert_type="fraud", message=f"High-risk fraud prediction in run {run.id}, row {row_number}", fraud_prediction=prediction))
            else:
                get_or_create_customer(customer_name)
                credit_prediction = CreditPrediction(**prediction_values, customer_name=customer_name)
                db.session.add(credit_prediction)
                if level == "HIGH":
                    db.session.add(Alert(alert_type="credit", message=f"High-risk credit prediction in run {run.id}, row {row_number}", credit_prediction=credit_prediction))
            run.successful_rows += 1
        except Exception as exc:
            db.session.add(PredictionRunItem(run_id=run.id, row_number=row_number, features=features, error=str(exc)[:500]))
            run.failed_rows += 1

    db.session.commit()
    return jsonify({"run": run.to_dict(), "items": [item.to_dict() for item in run.items]}), 201

@dashboard_bp.get("/prediction-runs")
@jwt_required()
def list_prediction_runs():
    query = PredictionRun.query.filter_by(user_id=current_user_id())
    model_type = request.args.get("model_type")
    if model_type in ("fraud", "credit"):
        query = query.filter_by(model_type=model_type)
    runs = query.order_by(PredictionRun.created_at.desc()).limit(100).all()
    return jsonify({"items": [run.to_dict() for run in runs]})

@dashboard_bp.get("/prediction-runs/<int:run_id>")
@jwt_required()
def get_prediction_run(run_id):
    run = PredictionRun.query.filter_by(id=run_id, user_id=current_user_id()).first()
    if not run:
        return jsonify({"error": "run not found"}), 404
    items = PredictionRunItem.query.filter_by(run_id=run.id).order_by(PredictionRunItem.row_number).all()
    return jsonify({"run": run.to_dict(), "items": [item.to_dict() for item in items]})

@fraud_bp.get("/fraud/history")
@jwt_required()
def fraud_history():
    page = max(request.args.get("page", 1, type=int), 1)
    pagination = FraudPrediction.query.filter_by(user_id=current_user_id()).order_by(FraudPrediction.created_at.desc()).paginate(page=page, per_page=50, error_out=False)
    return jsonify({"items": [prediction.to_dict() for prediction in pagination.items], "page": page, "pages": pagination.pages, "total": pagination.total})

@credit_bp.get("/credit/history")
@jwt_required()
def credit_history():
    page = max(request.args.get("page", 1, type=int), 1)
    pagination = CreditPrediction.query.filter_by(user_id=current_user_id()).order_by(CreditPrediction.created_at.desc()).paginate(page=page, per_page=50, error_out=False)
    return jsonify({"items": [prediction.to_dict() for prediction in pagination.items], "page": page, "pages": pagination.pages, "total": pagination.total})

@alerts_bp.get("/alerts")
@jwt_required()
def list_alerts():
    user_id = current_user_id()
    items = Alert.query.outerjoin(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).outerjoin(CreditPrediction, Alert.credit_prediction_id == CreditPrediction.id).filter(or_(FraudPrediction.user_id == user_id, CreditPrediction.user_id == user_id)).order_by(Alert.id.desc()).limit(100).all()
    return jsonify({"items": [{**alert.to_dict(), "title": f"{alert.alert_type.title()} alert", "description": alert.message, "severity": alert.fraud_prediction.risk_level if alert.fraud_prediction else (alert.credit_prediction.risk_level if alert.credit_prediction else "HIGH"), "transaction_id": alert.fraud_prediction.transaction_id if alert.fraud_prediction else None, "probability": alert.fraud_prediction.probability if alert.fraud_prediction else (alert.credit_prediction.probability if alert.credit_prediction else None)} for alert in items]})

@alerts_bp.patch("/alerts/<int:alert_id>")
@jwt_required()
def update_alert(alert_id):
    user_id = current_user_id()
    alert = Alert.query.outerjoin(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).outerjoin(CreditPrediction, Alert.credit_prediction_id == CreditPrediction.id).filter(Alert.id == alert_id, or_(FraudPrediction.user_id == user_id, CreditPrediction.user_id == user_id)).first()
    if not alert: return jsonify({"error": "alert not found"}), 404
    status = body().get("status")
    if status not in ("open", "reviewing", "reviewed", "resolved", "dismissed"):
        return jsonify({"error": "invalid status"}), 400
    alert.status = status
    db.session.add(AuditLog(user_id=int(get_jwt_identity()), action="alert_status_updated", resource_type="alert", resource_id=str(alert.id)))
    db.session.commit()
    return jsonify({"alert": alert.to_dict()})

@dashboard_bp.get("/dashboard/stats")
@jwt_required()
def dashboard_stats():
    fraud_predictions = FraudPrediction.query.order_by(FraudPrediction.created_at.desc()).all()
    credit_predictions = CreditPrediction.query.all()
    recent_alerts = Alert.query.order_by(Alert.created_at.desc()).limit(8).all()
    recent_transactions = []
    for prediction in fraud_predictions[:8]:
        recent_transactions.append({
            "id": prediction.id,
            "transaction_id": prediction.transaction_id or prediction.id,
            "amount": (prediction.features or {}).get("Amount", (prediction.features or {}).get("amount")),
            "created_at": prediction.created_at.isoformat(),
            "fraud_status": prediction.risk_level,
            "is_fraud": prediction.risk_level == "HIGH",
            "risk_score": prediction.probability,
        })
    trend_counts = {}
    for prediction in fraud_predictions:
        day = prediction.created_at.date().isoformat()
        trend_counts[day] = trend_counts.get(day, 0) + 1
    risk_counts = {}
    for prediction in credit_predictions:
        risk_counts[prediction.risk_level] = risk_counts.get(prediction.risk_level, 0) + 1
    return jsonify({
        "total_customers": db.session.query(func.count(Customer.id)).scalar() or 0,
        "total_transactions": db.session.query(func.count(Transaction.id)).scalar() or 0,
        "total_fraud_predictions": len(fraud_predictions),
        "total_credit_assessments": len(credit_predictions),
        "open_fraud_alerts": db.session.query(func.count(Alert.id)).filter(Alert.alert_type == "fraud", Alert.status == "open").scalar() or 0,
        "fraud_trend": [{"date": day, "count": trend_counts[day]} for day in sorted(trend_counts)[-14:]],
        "credit_risk_distribution": [{"risk": risk, "count": count} for risk, count in sorted(risk_counts.items())],
        "recent_transactions": recent_transactions,
        "recent_alerts": [{"id": alert.id, "title": alert.alert_type.title() + " alert", "description": alert.message, "severity": alert.fraud_prediction.risk_level if alert.fraud_prediction else (alert.credit_prediction.risk_level if alert.credit_prediction else "HIGH"), "status": alert.status, "created_at": alert.created_at.isoformat()} for alert in recent_alerts],
    })
