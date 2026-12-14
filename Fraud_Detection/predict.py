
import joblib
import pandas as pd

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

MODEL_PATH = (
    ROOT / "app/ml/artifacts/credit/credit_model.joblib"
)

model = joblib.load(MODEL_PATH)


def predict_credit(customer: dict) -> dict:

    features = [
        "person_income",
        "person_emp_length",
        "loan_amnt",
        "loan_percent_income",
        "cb_person_cred_hist_length",
        "person_home_ownership",
        "loan_intent",
        "cb_person_default_on_file"
    ]

    missing = set(features) - set(customer)

    if missing:
        raise ValueError(
            f"Missing required features: {sorted(missing)}"
        )

    X = pd.DataFrame(
        [{feature: customer[feature] for feature in features}]
    )

    probability = float(
        model.predict_proba(X)[0, 1]
    )

    # Demonstration thresholds only.
    if probability >= 0.50:
        risk = "HIGH"
    elif probability >= 0.20:
        risk = "MEDIUM"
    else:
        risk = "LOW"

    return {
        "default_probability": probability,
        "risk_level": risk,
        "model_type": "credit_risk"
    }
