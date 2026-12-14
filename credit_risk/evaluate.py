
import joblib
import pandas as pd

import pathlib as pathh
from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    average_precision_score,
    roc_auc_score,
    brier_score_loss
)

ROOT = pathh.Path(__file__).resolve().parent.parent

df = pd.read_csv(
    ROOT / "datasets" / "credit_risk_dataset.csv"
)

y = df["loan_status"].astype(int)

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

X = df[features]

X_train, X_temp, y_train, y_temp = train_test_split(
    X, y,
    test_size=0.30,
    stratify=y,
    random_state=42
)

X_val, X_test, y_val, y_test = train_test_split(
    X_temp, y_temp,
    test_size=0.50,
    stratify=y_temp,
    random_state=42
)

model = joblib.load(
    ROOT / "app/ml/artifacts/credit/credit_model.joblib"
)

probabilities = model.predict_proba(X_test)[:, 1]

predictions = (probabilities >= 0.50).astype(int)

print("\nCONFUSION MATRIX")
print(confusion_matrix(y_test, predictions))

print("\nCLASSIFICATION REPORT")
print(classification_report(
    y_test,
    predictions,
    zero_division=0
))

print("PR-AUC:", average_precision_score(
    y_test, probabilities
))

print("ROC-AUC:", roc_auc_score(
    y_test, probabilities
))

print("Brier score:", brier_score_loss(
    y_test, probabilities
))
