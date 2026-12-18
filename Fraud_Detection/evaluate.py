import pandas as pd

import pathlib as pathh
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    roc_auc_score,
    brier_score_loss
)
from xgboost import XGBClassifier

root = pathh.Path(__file__).resolve().parent.parent

df = pd.read_csv(root / "data" / "creditcard.csv")
df = df.sort_values("Time").reset_index(drop=True)
X = df.drop(columns=["Class"])
y = df["Class"].astype(int)
n = len(df)
train_end = int(n * 0.70)
val_end = int(n * 0.85)

X_train, y_train = X.iloc[:train_end], y.iloc[:train_end]
X_test, y_test = X.iloc[val_end:], y.iloc[val_end:]
scale_pos_weight = y_train.value_counts()[0] / y_train.value_counts()[1]

models = {
    "Logistic Regression": Pipeline([
        ("scaler", StandardScaler()),
        ("model", LogisticRegression(class_weight="balanced", max_iter=2000)),
    ]),
    "Random Forest": RandomForestClassifier(
        n_estimators=200,
        class_weight="balanced",
        min_samples_leaf=2,
        random_state=42,
        n_jobs=-1,
    ),
    "XGBoost": XGBClassifier(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        scale_pos_weight=scale_pos_weight,
        eval_metric="aucpr",
        random_state=42,
        n_jobs=-1,
    ),
}

print(
    f"Chronological test set: n={len(y_test)}, positives={int(y_test.sum())}, "
    f"prevalence={y_test.mean():.6%}"
)
print("Model | PR-AUC | ROC-AUC | Brier score")
for name, model in models.items():
    print(f"Training {name}...", flush=True)
    model.fit(X_train, y_train)
    probabilities = model.predict_proba(X_test)[:, 1]
    print(
        f"{name} | "
        f"{average_precision_score(y_test, probabilities):.6f} | "
        f"{roc_auc_score(y_test, probabilities):.6f} | "
        f"{brier_score_loss(y_test, probabilities):.6f}"
    )
