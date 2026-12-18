
from pathlib import Path

import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.impute import SimpleImputer
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    roc_auc_score,
    brier_score_loss
)
from xgboost import XGBClassifier

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "credit_risk_dataset.csv"

NUMERIC_FEATURES = [
    "person_income",
    "person_emp_length",
    "loan_amnt",
    "loan_percent_income",
    "cb_person_cred_hist_length",
]
CATEGORICAL_FEATURES = [
    "person_home_ownership",
    "loan_intent",
    "cb_person_default_on_file",
]

df = pd.read_csv(DATA_PATH)
y = df["loan_status"].astype(int)
X = df[NUMERIC_FEATURES + CATEGORICAL_FEATURES].copy()

X_train, X_temp, y_train, y_temp = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)
X_test, _, y_test, _ = train_test_split(
    X_temp, y_temp, test_size=0.5, random_state=42, stratify=y_temp
)

preprocessor = ColumnTransformer([
    ("numeric", Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ]), NUMERIC_FEATURES),
    ("categorical", Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("encoder", OneHotEncoder(handle_unknown="ignore")),
    ]), CATEGORICAL_FEATURES),
])

positive_weight = y_train.value_counts()[0] / y_train.value_counts()[1]
models = {
    "Logistic Regression": LogisticRegression(
        class_weight="balanced", max_iter=2000
    ),
    "Random Forest": RandomForestClassifier(
        n_estimators=250,
        class_weight="balanced",
        min_samples_leaf=3,
        random_state=42,
        n_jobs=-1,
    ),
    "XGBoost": XGBClassifier(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        scale_pos_weight=positive_weight,
        eval_metric="logloss",
        random_state=42,
        n_jobs=-1,
    ),
}

print(
    f"Held-out test rows: {len(y_test)}; positives: {int(y_test.sum())} "
    f"({y_test.mean():.2%})"
)
print("Model | PR-AUC | ROC-AUC | Brier score")
for name, classifier in models.items():
    model = Pipeline([
        ("preprocessor", preprocessor),
        ("classifier", classifier),
    ])
    model.fit(X_train, y_train)
    probabilities = model.predict_proba(X_test)[:, 1]

    print(
        f"{name} | "
        f"{average_precision_score(y_test, probabilities):.6f} | "
        f"{roc_auc_score(y_test, probabilities):.6f} | "
        f"{brier_score_loss(y_test, probabilities):.6f}"
    )
