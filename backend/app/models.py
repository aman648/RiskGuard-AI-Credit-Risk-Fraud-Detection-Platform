from datetime import datetime, timezone
from werkzeug.security import generate_password_hash, check_password_hash
from .extensions import db

def utcnow():
    return datetime.now(timezone.utc)

class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    full_name = db.Column(db.String(120), nullable=False)
    role = db.Column(db.String(30), nullable=False, default="analyst")
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)
    def check_password(self, password):
        return check_password_hash(self.password_hash, password)
    def to_dict(self):
        return {"id": self.id, "email": self.email, "full_name": self.full_name, "role": self.role}

class Customer(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    external_ref = db.Column(db.String(80), unique=True, nullable=True)
    full_name = db.Column(db.String(160), nullable=False)
    email = db.Column(db.String(255))
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    def to_dict(self):
        return {"id": self.id, "external_ref": self.external_ref, "name": self.full_name, "full_name": self.full_name, "email": self.email, "created_at": self.created_at.isoformat()}

class Transaction(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    customer_id = db.Column(db.Integer, db.ForeignKey("customer.id"), nullable=True)
    amount = db.Column(db.Float, nullable=False)
    currency = db.Column(db.String(8), default="INR")
    payload = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    def to_dict(self):
        return {"id": self.id, "customer_id": self.customer_id, "amount": self.amount, "currency": self.currency, "payload": self.payload, "created_at": self.created_at.isoformat()}

class LoanApplication(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    customer_id = db.Column(db.Integer, db.ForeignKey("customer.id"), nullable=True)
    loan_amount = db.Column(db.Float, nullable=False)
    payload = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    def to_dict(self):
        return {"id": self.id, "customer_id": self.customer_id, "loan_amount": self.loan_amount, "payload": self.payload, "created_at": self.created_at.isoformat()}

class PredictionRun(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False, index=True)
    model_type = db.Column(db.String(20), nullable=False, index=True)
    file_name = db.Column(db.String(255), nullable=False)
    total_rows = db.Column(db.Integer, nullable=False, default=0)
    successful_rows = db.Column(db.Integer, nullable=False, default=0)
    failed_rows = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    items = db.relationship("PredictionRunItem", backref="run", cascade="all, delete-orphan", lazy=True)

    def to_dict(self):
        return {
            "id": self.id,
            "model_type": self.model_type,
            "file_name": self.file_name,
            "total_rows": self.total_rows,
            "successful_rows": self.successful_rows,
            "failed_rows": self.failed_rows,
            "created_at": self.created_at.isoformat(),
        }

class PredictionRunItem(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    run_id = db.Column(db.Integer, db.ForeignKey("prediction_run.id"), nullable=False, index=True)
    row_number = db.Column(db.Integer, nullable=False)
    features = db.Column(db.JSON, nullable=False)
    probability = db.Column(db.Float)
    risk_level = db.Column(db.String(20))
    decision = db.Column(db.String(30))
    error = db.Column(db.String(500))
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self):
        return {
            "id": self.id,
            "row_number": self.row_number,
            "features": self.features,
            "probability": self.probability,
            "risk_level": self.risk_level,
            "decision": self.decision,
            "error": self.error,
            "created_at": self.created_at.isoformat(),
        }

class FraudPrediction(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=True, index=True)
    run_id = db.Column(db.Integer, db.ForeignKey("prediction_run.id"), nullable=True, index=True)
    features = db.Column(db.JSON)
    transaction_id = db.Column(db.Integer, db.ForeignKey("transaction.id"), nullable=True)
    probability = db.Column(db.Float, nullable=False)
    risk_level = db.Column(db.String(20), nullable=False)
    decision = db.Column(db.String(30), nullable=False)
    model_version = db.Column(db.String(80), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    alerts = db.relationship("Alert", backref="fraud_prediction", lazy=True)
    def to_dict(self):
        return {"id": self.id, "transaction_id": self.transaction_id, "run_id": self.run_id, "features": self.features, "fraud_probability": self.probability, "probability": self.probability, "risk_level": self.risk_level, "decision": self.decision, "model_version": self.model_version, "created_at": self.created_at.isoformat()}

class CreditPrediction(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=True, index=True)
    run_id = db.Column(db.Integer, db.ForeignKey("prediction_run.id"), nullable=True, index=True)
    customer_name = db.Column(db.String(160))
    features = db.Column(db.JSON)
    application_id = db.Column(db.Integer, db.ForeignKey("loan_application.id"), nullable=True)
    probability = db.Column(db.Float, nullable=False)
    risk_level = db.Column(db.String(20), nullable=False)
    decision = db.Column(db.String(30), nullable=False)
    model_version = db.Column(db.String(80), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    alerts = db.relationship("Alert", backref="credit_prediction", lazy=True)
    def to_dict(self):
        return {"id": self.id, "application_id": self.application_id, "run_id": self.run_id, "customer_name": self.customer_name, "features": self.features, "default_probability": self.probability, "probability": self.probability, "risk_level": self.risk_level, "decision": self.decision, "model_version": self.model_version, "created_at": self.created_at.isoformat()}

class Alert(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    alert_type = db.Column(db.String(40), nullable=False)
    message = db.Column(db.String(500), nullable=False)
    status = db.Column(db.String(20), default="open", nullable=False)
    fraud_prediction_id = db.Column(db.Integer, db.ForeignKey("fraud_prediction.id"))
    credit_prediction_id = db.Column(db.Integer, db.ForeignKey("credit_prediction.id"))
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    def to_dict(self):
        return {"id": self.id, "type": self.alert_type, "message": self.message, "status": self.status, "created_at": self.created_at.isoformat()}

class AuditLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"))
    action = db.Column(db.String(120), nullable=False)
    resource_type = db.Column(db.String(80))
    resource_id = db.Column(db.String(80))
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
