from pathlib import Path
import joblib
import json

class ModelService:
    def __init__(self, fraud_path=None, credit_path=None):
        self.paths = {"fraud": fraud_path, "credit": credit_path}
        self.models = {}
        self.feature_names = {}
        self.errors = {}
        for name, raw_path in self.paths.items():
            if not raw_path:
                self.errors[name] = "Model path is not configured"
                continue
            path = Path(raw_path).expanduser()
            if not path.is_absolute():
                path = (Path.cwd() / path).resolve()
            if not path.exists():
                self.errors[name] = f"Model artifact not found: {path}"
                continue
            try:
                self.models[name] = joblib.load(path)

                metadata_path = path.with_name("metadata.json")
                if metadata_path.exists():
                    with open(metadata_path, "r") as metadata_file:
                        metadata = json.load(metadata_file)
                    self.feature_names[name] = metadata.get("features", [])
            except Exception as exc:
                self.errors[name] = f"Could not load artifact: {exc}"

    def status(self):
        return {name: {"loaded": name in self.models, "error": self.errors.get(name)} for name in self.paths}

    def predict_probability(self, name, payload):
        model = self.models.get(name)
        if model is None:
            raise RuntimeError(f"{name.title()} model unavailable: {self.errors.get(name, 'not loaded')}")

        import pandas as pd

        feature_names = self.feature_names.get(name)
        if feature_names:
            missing = [feature for feature in feature_names if feature not in payload]
            if missing:
                raise ValueError(f"Missing model features: {', '.join(missing)}")
            frame = pd.DataFrame([{feature: payload[feature] for feature in feature_names}])
        else:
            frame = pd.DataFrame([payload])

        if hasattr(model, "predict_proba"):
            probabilities = model.predict_proba(frame)
            classes = list(getattr(model, "classes_", [0, 1]))
            positive_index = classes.index(1) if 1 in classes else -1
            return float(probabilities[0][positive_index])
        if hasattr(model, "decision_function"):
            import numpy as np
            score = float(model.decision_function(frame)[0])
            return float(1 / (1 + np.exp(-score)))
        raise RuntimeError("Loaded artifact must expose predict_proba or decision_function")
