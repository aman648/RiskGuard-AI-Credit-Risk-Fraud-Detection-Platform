import pandas as pd
import numpy as np
from pathlib import Path


path = Path(__file__).resolve().parent.parent / "datasets" / "creditcard.csv"


df = pd.read_csv(path)


print("\n--- DATASET SHAPE ---")
print(df.shape)

print("\n--- FIRST FIVE RECORDS ---")
print(df.head())

print("\n--- DATA TYPES ---")
print(df.dtypes)

print("\n--- MISSING VALUES ---")
print(df.isnull().sum().sum())

print("\n--- DUPLICATES ---")
print(df.duplicated().sum())

print("\n--- TARGET DISTRIBUTION ---")
print(df["Class"].value_counts())

print("\n--- TARGET PERCENTAGES ---")
print(df["Class"].value_counts(normalize=True) * 100)

print("\n--- AMOUNT STATISTICS ---")
print(df["Amount"].describe())

print("\n--- FRAUD AMOUNT STATISTICS ---")
print(df.groupby("Class")["Amount"].describe())
