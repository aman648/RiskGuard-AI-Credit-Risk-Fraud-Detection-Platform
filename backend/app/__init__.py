from flask import Flask, jsonify
from flask_cors import CORS
from .config import Config
from .extensions import db, migrate, jwt
from .models import User, Customer, Transaction, LoanApplication, FraudPrediction, CreditPrediction, Alert, AuditLog
from .api import register_blueprints

def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)
    CORS(app, resources={r"/api/*": {"origins": "*", "supports_credentials": True}})

    from .services.model_service import ModelService
    app.extensions["riskguard_models"] = ModelService(
        app.config.get("FRAUD_MODEL_PATH"),
        app.config.get("CREDIT_MODEL_PATH"),
    )

    register_blueprints(app)

    @app.get("/api/v1/health")
    def health():
        models = app.extensions["riskguard_models"].status()
        return jsonify({"status": "ok", "service": "RiskGuard AI API", "models": models}), 200

    @app.errorhandler(404)
    def not_found(_):
        return jsonify({"error": "not_found", "message": "Resource not found"}), 404

    @app.errorhandler(500)
    def server_error(_):
        return jsonify({"error": "internal_server_error", "message": "Unexpected server error"}), 500

    return app
