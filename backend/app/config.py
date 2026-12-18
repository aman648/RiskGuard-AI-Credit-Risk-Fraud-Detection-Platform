import os
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")


def model_path_from_env(name, default):
    path = Path(os.getenv(name, default)).expanduser()
    return str(path if path.is_absolute() else (ROOT / path).resolve())

class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-this")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "dev-jwt-only-change-this")
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL", "sqlite:///riskguard.db")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_ACCESS_TOKEN_EXPIRES = 60 * 60 * 8
    DEBUG = os.getenv("FLASK_DEBUG", "0") == "1"
    CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
    FRAUD_MODEL_PATH = model_path_from_env(
        "FRAUD_MODEL_PATH", "../app/ml/artifacts/fraud/fraud_model.joblib"
    )
    CREDIT_MODEL_PATH = model_path_from_env(
        "CREDIT_MODEL_PATH", "../app/ml/artifacts/credit/credit_model.joblib"
    )
