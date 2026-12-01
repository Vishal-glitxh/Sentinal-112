"""Authoritative assessment for server-connected call intake."""
import re

RULES = (
    (r"unconscious|not breathing|cannot breathe|can't breathe|heavy bleeding|heart attack|stroke", "Ambulance", True),
    (r"fire|trapped in smoke|explosion", "Fire and rescue", True),
    (r"attack|weapon|shooting|stabbing|assault", "Police", True),
    (r"accident|crash|injur\w*|ambulance", "Ambulance", False),
)


def assess(text, dropped):
    matches = []
    for pattern, service, immediate in RULES:
        match = re.search(rf"\b(?:{pattern})\b", text, re.I)
        if match:
            matches.append((match[0], service, immediate))
    location = re.search(r"\b(?:near|at|opposite|outside)\s+([^.!?\n;]{3,75})", text, re.I)
    location = re.split(r"\s+(?:and|where|with)\s+", location[1], maxsplit=1, flags=re.I)[0].strip() if location else ""
    misuse = re.search(r"\b(this is a prank|just a prank|called as a joke|diall?ed accidentally|wrong number)\b", text, re.I)
    evidence = [f"Transcript mentions “{quote}”." for quote, _, _ in matches]
    if not text.strip():
        evidence.append("No usable speech was captured. Distress is still possible.")
    if dropped:
        evidence.append("The connection dropped before verification.")
    if not evidence:
        evidence.append("The transcript contains insufficient evidence to establish urgency.")
    follow_up = "Can you confirm the nearest landmark and tell me what is happening now?"
    if dropped or not text.strip():
        follow_up = "Review available caller details and decide whether to attempt a callback."
    elif location:
        follow_up = "Can you confirm the exact location and tell me what is happening now?"
    return {
        "urgency": "Immediate" if any(urgent for _, _, urgent in matches) else "Priority review" if matches else "Needs review",
        "service": " / ".join(dict.fromkeys(service for _, service, _ in matches)) or "Operator to determine",
        "location": location,
        "misuseCue": misuse[0] if misuse else "",
        "evidence": evidence,
        "followUp": follow_up,
    }
