import json
import joblib
import pandas as pd
import numpy as np

import pathlib as pathh
from sklearn.model_selection import cross_val_score, StratifiedKFold, train_test_split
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


path = pathh.Path(__file__).resolve().parent.parent

DATA_PATH = pathh.Path(__file__).resolve().parent.parent / "datasets" / "credit_risk_dataset.csv"

ARTIFACT_DIR = pathh.Path(__file__).resolve().parent.parent / "app" / "ml" / "artifacts" / "credit"

ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)


pf = pd.read_csv(DATA_PATH)


y = pf["loan_status"].astype(int)
X = pf.drop("loan_status", axis=1)


number_features = [
    "person_income",
    "person_emp_length",
    "loan_amnt",
    "loan_percent_income",
    "cb_person_cred_hist_length"
]

categorical_features = [
    "person_home_ownership",
    "loan_intent",
    "cb_person_default_on_file"
]
features_columns = number_features + categorical_features

X= pf[features_columns].copy()


x_train, x_temp , y_train, y_temp = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

x_test, x_val , y_test, y_val = train_test_split(
    x_temp, y_temp, test_size=0.5, random_state=42, stratify=y_temp
)


#preprocesing data 
numeric_transformer = Pipeline([
    ("imputer", SimpleImputer(strategy="median")),
    ("scaler", StandardScaler())
])


categorical_transformer = Pipeline([
    ("imputer", SimpleImputer(strategy="most_frequent")),
    ("encoder", OneHotEncoder(handle_unknown="ignore"))
])

preprocessor = ColumnTransformer([
    ("numeric", numeric_transformer, number_features),
    ("categorical", categorical_transformer, categorical_features)
])


positive_weight = (
    y_train.value_counts()[0] /
    y_train.value_counts()[1]
)

models = {
    "logistic_regression": LogisticRegression(
        class_weight="balanced",
        max_iter=2000
    ),

    "random_forest": RandomForestClassifier(
        n_estimators=250,
        class_weight="balanced",
        min_samples_leaf=3,
        random_state=42,
        n_jobs=-1
    ),

    "xgboost": XGBClassifier(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        scale_pos_weight=positive_weight,
        eval_metric="logloss",
        random_state=42,
        n_jobs=-1
    )
}

results = {}

for name, classifier in models.items():

    pipeline = Pipeline([
        ("preprocessor", preprocessor),
        ("classifier", classifier)
    ])

    print(f"\nTraining {name}...")

    pipeline.fit(x_train, y_train)

    probabilities = pipeline.predict_proba(x_val)[:, 1]

    pr_auc = average_precision_score(
        y_val, probabilities
    )

    roc_auc = roc_auc_score(
        y_val, probabilities
    )

    brier = brier_score_loss(
        y_val, probabilities
    )

    results[name] = {
        "pipeline": pipeline,
        "pr_auc": float(pr_auc),
        "roc_auc": float(roc_auc),
        "brier_score": float(brier)
    }

    print("PR-AUC:", round(pr_auc, 4))
    print("ROC-AUC:", round(roc_auc, 4))
    print("Brier:", round(brier, 4))


best_name = max(
    results,
    key=lambda name: results[name]["pr_auc"]
)

best_pipeline = results[best_name]["pipeline"]

joblib.dump(
    best_pipeline,
    ARTIFACT_DIR / "credit_model.joblib"
)

metadata = {
    "model_name": best_name,
    "target": "loan_status",
    "features": features_columns,
    "validation_pr_auc": results[best_name]["pr_auc"],
    "validation_roc_auc": results[best_name]["roc_auc"],
    "validation_brier_score": results[best_name]["brier_score"]
}

with open(ARTIFACT_DIR / "metadata.json", "w") as f:
    json.dump(metadata, f, indent=4)

print("\nSelected model:", best_name)
print("Credit model saved successfully.")
