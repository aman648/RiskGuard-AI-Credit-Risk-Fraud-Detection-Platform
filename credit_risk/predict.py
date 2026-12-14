
import joblib
import pandas as pd

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

MODEL_PATH = (
    ROOT / "app/ml/artifacts/fraud/fraud_model.joblib"
)

model = joblib.load(MODEL_PATH)


def predict_fraud(transaction: dict) -> dict:

    # Model requires exactly the training features.
    expected_features = [
        "Time", "Amount"
    ] + [f"V{i}" for i in range(1, 29)]

    missing = set(expected_features) - set(transaction)

    if missing:
        raise ValueError(
            f"Missing required features: {sorted(missing)}"
        )

    X = pd.DataFrame(
        [{feature: transaction[feature]
          for feature in expected_features}]
    )

    probability = float(
        model.predict_proba(X)[0, 1]
    )

    # Demonstration thresholds only.
    if probability >= 0.80:
        risk = "CRITICAL"
    elif probability >= 0.50:
        risk = "HIGH"
    elif probability >= 0.20:
        risk = "MEDIUM"
    else:
        risk = "LOW"

    return {
        "fraud_probability": probability,
        "risk_level": risk,
        "model_type": "fraud_detection"
    }
