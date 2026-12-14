# RiskGuard AI – Flask Backend

Flask REST backend for the RiskGuard AI fraud-detection and credit-risk application.

## Included
- Flask application factory and versioned REST API
- JWT registration/login and authenticated routes
- SQLAlchemy entities for users, customers, transactions, loan applications, predictions, alerts and audit logs
- Flask-Migrate / Alembic migrations
- Configurable Joblib model loading
- Fraud and credit prediction endpoints
- Dashboard statistics and alert workflow
- Pytest starter tests
- CORS configured for a React dev server

## Requirements
Use Python 3.12 on macOS. The backend expects saved inference artifacts (ideally complete sklearn Pipelines including preprocessing) as Joblib files.

## Setup
```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip setuptools wheel
pip install -r requirements.txt
cp .env.example .env
```

Default local database is SQLite at `instance/riskguard.db`. To use local PostgreSQL, set DATABASE_URL in `.env`, e.g.
`postgresql+psycopg://riskguard:yourpassword@localhost:5432/riskguard`

## Model artifacts
Set absolute paths in `.env` for the two saved model pipelines:
- FRAUD_MODEL_PATH=/absolute/path/to/fraud_model.joblib
- CREDIT_MODEL_PATH=/absolute/path/to/credit_model.joblib

If a model is not configured or cannot be loaded, health reports it as unavailable and prediction returns HTTP 503. Do not point the backend to a training script or raw dataset. Save the fitted preprocessing + estimator as one Pipeline where possible.

## Database migrations
```bash
flask --app run.py db init
flask --app run.py db migrate -m "initial schema"
flask --app run.py db upgrade
```
Run `db init` only once. If migrations folder is already present, skip it and use migrate/upgrade.

## Start
```bash
python run.py
```
Open http://127.0.0.1:5000/api/v1/health

## API docs / quick manual test
This scaffold does not bundle Swagger UI. Use curl or Postman. Register:
```bash
curl -X POST http://127.0.0.1:5000/api/v1/auth/register -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"ChangeThisPassword123","full_name":"Demo Analyst"}'
```
Login:
```bash
curl -X POST http://127.0.0.1:5000/api/v1/auth/login -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"ChangeThisPassword123"}'
```
Copy access_token, then use `Authorization: Bearer TOKEN` on protected endpoints.

Fraud prediction:
```bash
curl -X POST http://127.0.0.1:5000/api/v1/fraud/predict -H 'Content-Type: application/json' -H 'Authorization: Bearer TOKEN' -d '{"features":{"Time":1000,"Amount":50,"V1":0,"V2":0,"V3":0,"V4":0,"V5":0,"V6":0,"V7":0,"V8":0,"V9":0,"V10":0,"V11":0,"V12":0,"V13":0,"V14":0,"V15":0,"V16":0,"V17":0,"V18":0,"V19":0,"V20":0,"V21":0,"V22":0,"V23":0,"V24":0,"V25":0,"V26":0,"V27":0,"V28":0}}'
```
Credit prediction must use the exact feature names and data types expected by your fitted credit pipeline. The current project feature set discussed is `person_income`, `person_emp_length`, `loan_amnt`, `loan_percent_income`, `cb_person_cred_hist_length`, `person_home_ownership`, `loan_intent`, `cb_person_default_on_file`.

http://127.0.0.1:5000/api/v1/credit/predict

## Tests
```bash
pytest -q
```

## Important production hardening
This is a development foundation, not a production-certified lending/fraud system. Before deployment: disable public registration or add invitations/admin provisioning; implement stricter schemas and per-role authorization; add rate limiting, CSRF strategy if cookie auth is used, secrets management, HTTPS, structured logs, PII retention controls, model calibration/validation, threshold governance, fairness review, idempotency and audit coverage. Risk thresholds in `routes.py` are demonstration defaults and must be selected using validation data and policy approval.
