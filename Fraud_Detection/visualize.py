import  pandas as pd
import matplotlib.pyplot as plt
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "datasets" / "creditcard.csv"
df = pd.read_csv(path)


df["Class"].value_counts().plot(kind="bar", color=["blue", "red"])
plt.title("Class Distribution")
plt.xlabel("Class (0 = Normal, 1 = Fraud)")
plt.ylabel("Transaction Count")
plt.tight_layout()
plt.show()


df.boxplot(
    column="Amount",
    by="Class"
)
plt.title("Transaction Amount by Class")
plt.suptitle("")
plt.xlabel("Class")
plt.ylabel("Amount")
plt.tight_layout()
plt.show()


fraud = df[df["Class"] == 1]

plt.scatter(
    fraud["Time"],
    fraud["Amount"],
    alpha=0.6
)
plt.title("Fraud Transactions Over Time")
plt.xlabel("Time")
plt.ylabel("Amount")
plt.tight_layout()
plt.show()