import joblib
import pandas as pd

import pathlib as pathh
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    average_precision_score,
    roc_auc_score,
    brier_score_loss
)

root = pathh.Path(__file__).resolve().parent.parent

df = pd.read_csv(root / "datasets" / "creditcard.csv")
df = df.sort_values("Time").reset_index(drop=True)
n = len(df)
train_end = int(n * 0.70)
val_end = int(n * 0.85)

test = df.iloc[val_end:]

X_test = test.drop(columns=["Class"])
y_test = test["Class"]

model = joblib.load(
    root / "app/ml/artifacts/fraud/fraud_model.joblib"
)

probabilities = model.predict_proba(X_test)[:, 1]

# Initial threshold; optimize separately using validation data.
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
