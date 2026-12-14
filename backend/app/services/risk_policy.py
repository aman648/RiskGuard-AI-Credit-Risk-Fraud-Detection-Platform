def classify(probability, medium_threshold=0.10, high_threshold=0.50):
    if probability >= high_threshold:
        return "HIGH", "REVIEW"
    if probability >= medium_threshold:
        return "MEDIUM", "MANUAL_REVIEW"
    return "LOW", "ALLOW"
