import pandas as pd
import numpy as np
from pathlib import Path


path = Path(__file__).resolve().parent.parent / "datasets" / "credit_risk_dataset.csv"

df = pd.read_csv(path)


print("\n--- DATASET SHAPE ---")
print(df.shape)
print("\n--- FIRST FIVE RECORDS ---")
print(df.head())
print("\n--- DATA TYPES ---")
print(df.dtypes)
print(df['loan_status'].value_counts())
print("\n--- MISSING VALUES ---")
print(df.isnull().sum().sum())
print("\n--- DUPLICATES ---")
print(df.duplicated().sum())

print("loan ratio to income")
print(df["loan_amnt"] / df["person_income"] * 100)

print(df["loan_status"].value_counts(normalize=True) * 100)


print(df.groupby("loan_intent")["loan_status"].mean())
print(df.groupby("person_home_ownership")["loan_status"].mean())