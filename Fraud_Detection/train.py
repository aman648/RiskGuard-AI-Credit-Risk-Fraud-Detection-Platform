import json
import joblib
import pandas as pd
import numpy as np
import pathlib as pathh


from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import average_precision_score
from xgboost import XGBClassifier

root = pathh.Path(__file__).resolve().parent.parent
ARTIFACT_DIR = root / "app/ml/artifacts/fraud"
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)


df = pd.read_csv(root / "datasets" / "creditcard.csv")
x= df.drop("Class", axis=1)
y= df["Class"]

df = df.sort_values("Time").reset_index(drop=True)

n=len(df)
train_end = int(n * 0.70)
val_end = int(n * 0.85)


X_train, y_train = x.iloc[:train_end], y.iloc[:train_end]
X_val, y_val = x.iloc[train_end:val_end], y.iloc[train_end:val_end]
X_test, y_test = x.iloc[val_end:], y.iloc[val_end:]

scale_pos_weight = (
    y_train.value_counts()[0] /
    y_train.value_counts()[1]
)


models = {
    "logistic_regression": Pipeline([
        ("scaler", StandardScaler()),
        ("model", LogisticRegression(
            class_weight="balanced",
            max_iter=2000
        ))
    ]),

    "random_forest": RandomForestClassifier(
        n_estimators=200,
        class_weight="balanced",
        min_samples_leaf=2,
        random_state=42,
        n_jobs=-1
    ),

    "xgboost": XGBClassifier(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        scale_pos_weight=scale_pos_weight,
        eval_metric="aucpr",
        random_state=42,
        n_jobs=-1
    )
}

results = {}

for model_name, model in models.items():
    print(f"\n--- TRAINING {model_name.upper()} ---")
    model.fit(X_train, y_train)
    posiblity = model.predict_proba(X_val)[:, 1]
    avg_precision = average_precision_score(y_val, posiblity)

    results[model_name] = {
        "model": model,
        "validation_pr_auc": float(avg_precision)
    }

    print(f"Validation PR-AUC: {avg_precision:.4f}")

best_name = max(
    results,
    key=lambda name: results[name]["validation_pr_auc"]
)

best_model = results[best_name]["model"]

joblib.dump(
    best_model,
    ARTIFACT_DIR / "fraud_model.joblib"
)

metadata = {
    "model_name": best_name,
    "target": "Class",
    "features": list(x.columns),
    "validation_pr_auc": results[best_name]["validation_pr_auc"],
    "split": "chronological 70/15/15"
}

with open(ARTIFACT_DIR / "metadata.json", "w") as f:
    json.dump(metadata, f, indent=4)

print("\nSelected model:", best_name)
print("Model saved successfully.")
