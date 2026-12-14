from .routes import auth_bp, customers_bp, transactions_bp, fraud_bp, credit_bp, alerts_bp, dashboard_bp

def register_blueprints(app):
    prefix = "/api/v1"
    for blueprint in (auth_bp, customers_bp, transactions_bp, fraud_bp, credit_bp, alerts_bp, dashboard_bp):
        app.register_blueprint(blueprint, url_prefix=prefix)
