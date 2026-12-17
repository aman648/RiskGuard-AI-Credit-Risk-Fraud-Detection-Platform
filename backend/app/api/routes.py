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

def get_or_create_customer(name, email=None, source="manual"):
    normalized_name = str(name or "").strip()
    if not normalized_name:
        return None
    customer = Customer.query.filter(func.lower(Customer.full_name) == normalized_name.lower()).first()
    if customer:
        if email:
            customer.email = str(email).strip().lower()[:255]
        if source == "manual" and customer.external_ref and customer.external_ref.startswith("csv:"):
            customer.external_ref = None
        return customer
    external_ref = None
    if source == "csv":
        external_ref = ("csv:" + normalized_name.lower().replace(" ", "-"))[:80]
        if Customer.query.filter_by(external_ref=external_ref).first():
            external_ref = None
    customer = Customer(full_name=normalized_name[:160], email=(str(email).strip().lower()[:255] if email else None), external_ref=external_ref)
    db.session.add(customer)
    db.session.flush()
    return customer

def cleanup_orphan_csv_customers(names):
    for name in set(filter(None, names)):
        customer = Customer.query.filter(func.lower(Customer.full_name) == name.lower()).first()
        if not customer or not customer.external_ref or not customer.external_ref.startswith("csv:"):
            continue
        remaining_prediction = CreditPrediction.query.filter(func.lower(CreditPrediction.customer_name) == name.lower()).first()
        linked_loan = LoanApplication.query.filter_by(customer_id=customer.id).first()
        linked_transaction = Transaction.query.filter_by(customer_id=customer.id).first()
        if not remaining_prediction and not linked_loan and not linked_transaction:
            db.session.delete(customer)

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

@customers_bp.get("/customers/<int:customer_id>/loans")
@jwt_required()
def list_customer_loans(customer_id):
    customer = db.session.get(Customer, customer_id)
    if not customer:
        return jsonify({"error": "customer not found"}), 404
    loan_applications = LoanApplication.query.filter_by(customer_id=customer.id).order_by(LoanApplication.created_at.desc()).all()
    credit_predictions = CreditPrediction.query.filter(
        func.lower(CreditPrediction.customer_name) == customer.full_name.lower()
    ).order_by(CreditPrediction.created_at.desc()).all()
    items = [
        {
            "id": f"application-{application.id}",
            "record_type": "loan_application",
            "loan_amount": application.loan_amount,
            "risk_level": None,
            "decision": None,
            "probability": None,
            "run_id": None,
            "features": application.payload,
            "created_at": application.created_at.isoformat(),
        }
        for application in loan_applications
    ] + [
        {
            "id": f"assessment-{prediction.id}",
            "record_type": "credit_assessment",
            "loan_amount": (prediction.features or {}).get("loan_amnt"),
            "risk_level": prediction.risk_level,
            "decision": prediction.decision,
            "probability": prediction.probability,
            "run_id": prediction.run_id,
            "features": prediction.features,
            "created_at": prediction.created_at.isoformat(),
        }
        for prediction in credit_predictions
    ]
    items.sort(key=lambda item: item["created_at"], reverse=True)
    return jsonify({"items": items, "total": len(items)})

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
    customer_email = str(data.get("customer_email") or data.get("email") or features.get("customer_email") or features.get("email") or "").strip()
    if customer_email and ("@" not in customer_email or len(customer_email) > 255):
        return jsonify({"error": "customer_email must be a valid email address"}), 400
    features = {key: value for key, value in features.items() if key != "customer_name"}
    features = {key: value for key, value in features.items() if key not in ("customer_email", "email")}
    try:
        income = float(features.get("person_income"))
        loan_amount = float(features.get("loan_amnt"))
        if income <= 0 or loan_amount < 0:
            raise ValueError()
        features["loan_percent_income"] = loan_amount / income
    except (TypeError, ValueError, ZeroDivisionError):
        return jsonify({"error": "person_income must be positive and loan_amnt must be a valid non-negative number"}), 400
    try:
        probability = current_app.extensions["riskguard_models"].predict_probability("credit", features)
    except RuntimeError as exc:
        return jsonify({"error": "model_unavailable", "message": str(exc)}), 503
    except Exception as exc:
        return jsonify({"error": "prediction_failed", "message": str(exc)}), 422
    level, decision = classify(probability, 0.10, 0.30)
    get_or_create_customer(customer_name, customer_email or None, "csv")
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
            customer_email = str(row.get("customer_email") or row.get("email") or features.get("customer_email") or features.get("email") or "").strip() if model_type == "credit" else ""
            if model_type == "credit" and not customer_name:
                raise ValueError("customer_name is required")
            if model_type == "credit" and customer_email and ("@" not in customer_email or len(customer_email) > 255):
                raise ValueError("customer_email must be a valid email address")
            features = {key: value for key, value in features.items() if key != "customer_name"}
            features = {key: value for key, value in features.items() if key not in ("customer_email", "email")}
            if model_type == "credit":
                income = float(features.get("person_income"))
                loan_amount = float(features.get("loan_amnt"))
                if income <= 0 or loan_amount < 0:
                    raise ValueError("person_income must be positive and loan_amnt must be non-negative")
                features["loan_percent_income"] = loan_amount / income
            probability, (level, decision) = predict_for_run(model_type, features)
            item = PredictionRunItem(run_id=run.id, row_number=row_number, features={**features, **({"customer_name": customer_name, "customer_email": customer_email or None} if model_type == "credit" else {})}, probability=probability, risk_level=level, decision=decision)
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
                get_or_create_customer(customer_name, customer_email or None, "csv")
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

@dashboard_bp.delete("/prediction-runs/<int:run_id>")
@jwt_required()
def delete_prediction_run(run_id):
    run = PredictionRun.query.filter_by(id=run_id, user_id=current_user_id()).first()
    if not run:
        return jsonify({"error": "run not found"}), 404
    fraud_predictions = FraudPrediction.query.filter_by(run_id=run.id).all()
    credit_predictions = CreditPrediction.query.filter_by(run_id=run.id).all()
    credit_customer_names = [prediction.customer_name for prediction in credit_predictions if prediction.customer_name]
    fraud_ids = [prediction.id for prediction in fraud_predictions]
    credit_ids = [prediction.id for prediction in credit_predictions]
    if fraud_ids:
        Alert.query.filter(Alert.fraud_prediction_id.in_(fraud_ids)).delete(synchronize_session=False)
        FraudPrediction.query.filter(FraudPrediction.id.in_(fraud_ids)).delete(synchronize_session=False)
    if credit_ids:
        Alert.query.filter(Alert.credit_prediction_id.in_(credit_ids)).delete(synchronize_session=False)
        CreditPrediction.query.filter(CreditPrediction.id.in_(credit_ids)).delete(synchronize_session=False)
    cleanup_orphan_csv_customers(credit_customer_names)
    db.session.delete(run)
    db.session.commit()
    return jsonify({"deleted": True, "id": run_id})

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
    per_page = min(max(request.args.get("per_page", 50, type=int), 1), 1000)
    pagination_query = CreditPrediction.query.filter_by(user_id=current_user_id())
    if request.args.get("manual", "false").lower() == "true":
        pagination_query = pagination_query.filter(CreditPrediction.run_id.is_(None))
    pagination = pagination_query.order_by(CreditPrediction.created_at.desc()).paginate(page=page, per_page=per_page, error_out=False)
    return jsonify({"items": [prediction.to_dict() for prediction in pagination.items], "page": page, "pages": pagination.pages, "per_page": per_page, "total": pagination.total})

@alerts_bp.get("/alerts")
@jwt_required()
def list_alerts():
    user_id = current_user_id()
    items = Alert.query.join(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).filter(
        Alert.alert_type == "fraud",
        FraudPrediction.user_id == user_id,
    ).order_by(Alert.id.desc()).limit(100).all()
    return jsonify({"items": [{
        **alert.to_dict(),
        "title": "Transaction fraud alert",
        "description": alert.message,
        "severity": alert.fraud_prediction.risk_level,
        "transaction_id": alert.fraud_prediction.transaction_id or alert.fraud_prediction.id,
        "prediction_id": alert.fraud_prediction.id,
        "run_id": alert.fraud_prediction.run_id,
        "source": "CSV file run" if alert.fraud_prediction.run_id else "Manual transaction check",
        "amount": (alert.fraud_prediction.features or {}).get("Amount", (alert.fraud_prediction.features or {}).get("amount")),
        "probability": alert.fraud_prediction.probability,
    } for alert in items]})

@alerts_bp.patch("/alerts/<int:alert_id>")
@jwt_required()
def update_alert(alert_id):
    user_id = current_user_id()
    alert = Alert.query.join(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).filter(
        Alert.id == alert_id,
        Alert.alert_type == "fraud",
        FraudPrediction.user_id == user_id,
    ).first()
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
    recent_alerts = Alert.query.join(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).filter(
        Alert.alert_type == "fraud"
    ).order_by(Alert.created_at.desc()).limit(8).all()
    recent_transactions = []
    for prediction in fraud_predictions[:8]:
        recent_transactions.append({
            "id": prediction.id,
            "transaction_id": prediction.transaction_id or prediction.id,
            "source": "CSV file run" if prediction.run_id else "Manual transaction check",
            "run_id": prediction.run_id,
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
        "open_fraud_alerts": db.session.query(func.count(Alert.id)).join(FraudPrediction, Alert.fraud_prediction_id == FraudPrediction.id).filter(Alert.alert_type == "fraud", Alert.status == "open").scalar() or 0,
        "fraud_trend": [{"date": day, "count": trend_counts[day]} for day in sorted(trend_counts)[-14:]],
        "credit_risk_distribution": [{"risk": risk, "count": count} for risk, count in sorted(risk_counts.items())],
        "recent_transactions": recent_transactions,
        "recent_alerts": [{"id": alert.id, "title": "Transaction fraud alert", "description": alert.message, "severity": alert.fraud_prediction.risk_level, "status": alert.status, "transaction_id": alert.fraud_prediction.transaction_id or alert.fraud_prediction.id, "source": "CSV file run" if alert.fraud_prediction.run_id else "Manual transaction check", "amount": (alert.fraud_prediction.features or {}).get("Amount", (alert.fraud_prediction.features or {}).get("amount")), "probability": alert.fraud_prediction.probability, "created_at": alert.created_at.isoformat()} for alert in recent_alerts],
    })

@credit_bp.delete("/credit/predictions/<int:prediction_id>")
@jwt_required()
def delete_credit_prediction(prediction_id):
    prediction = CreditPrediction.query.filter_by(id=prediction_id, user_id=current_user_id()).first()
    if not prediction:
        return jsonify({"error": "prediction not found"}), 404
    if prediction.run_id is not None:
        return jsonify({"error": "file-run predictions must be deleted with their run"}), 400
    Alert.query.filter_by(credit_prediction_id=prediction.id).delete(synchronize_session=False)
    db.session.delete(prediction)
    db.session.commit()
    return jsonify({"deleted": True, "id": prediction_id})

@credit_bp.post("/credit/predictions/delete-selected")
@jwt_required()
def delete_selected_credit_predictions():
    ids = body().get("ids")
    if not isinstance(ids, list) or not ids or len(ids) > 1000:
        return jsonify({"error": "ids must be a non-empty list of at most 1000 prediction IDs"}), 400
    try:
        prediction_ids = {int(value) for value in ids}
    except (TypeError, ValueError):
        return jsonify({"error": "ids must contain only integer prediction IDs"}), 400
    predictions = CreditPrediction.query.filter(
        CreditPrediction.user_id == current_user_id(),
        CreditPrediction.run_id.is_(None),
        CreditPrediction.id.in_(prediction_ids),
    ).all()
    if not predictions:
        return jsonify({"error": "no selected manual predictions were found"}), 404
    deleted_ids = [prediction.id for prediction in predictions]
    Alert.query.filter(Alert.credit_prediction_id.in_(deleted_ids)).delete(synchronize_session=False)
    for prediction in predictions:
        db.session.delete(prediction)
    db.session.commit()
    return jsonify({"deleted": len(deleted_ids), "ids": deleted_ids})

@customers_bp.delete("/customers")
@jwt_required()
def delete_all_customers():
    customer_count = Customer.query.count()
    Transaction.query.update({Transaction.customer_id: None}, synchronize_session=False)
    LoanApplication.query.update({LoanApplication.customer_id: None}, synchronize_session=False)
    Customer.query.delete(synchronize_session=False)
    db.session.commit()
    return jsonify({"deleted": customer_count})
