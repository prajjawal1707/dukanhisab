import os
import json
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from google import genai
from google.genai import types


app = FastAPI(title="Dukaan Hisaab AI")

# Local prototype frontend addresses
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


MODEL = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
API_KEY = os.getenv("GEMINI_API_KEY", "")


class Transaction(BaseModel):
    amount: float = Field(
        description="Transaction amount in INR. Use 0 if unclear."
    )
    kind: Literal["income", "expense", "unknown"] = Field(
        description="Whether money came in, went out, or is unclear."
    )
    description: str = Field(
        description="Short, clean description of the transaction."
    )


class AIResult(BaseModel):
    intent: Literal["transaction", "summary", "correction", "other"]
    transactions: list[Transaction]
    assistant_reply: str
    clarification_question: str


@app.get("/health")
def health():
    return {
        "status": "ok",
        "ai_configured": bool(API_KEY),
        "model": MODEL,
    }


@app.post("/api/understand", response_model=AIResult)
def understand(payload: dict):
    text = str(payload.get("text", "")).strip()

    if not text:
        raise HTTPException(
            status_code=400,
            detail="Please provide spoken text."
        )

    if len(text) > 1000:
        raise HTTPException(
            status_code=400,
            detail="Please keep the voice message under 1000 characters."
        )

    if not API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured."
        )

    prompt = f"""
You are Dukaan Hisaab, a careful Hindi and Hinglish accounting assistant
for small Indian shopkeepers.

Understand the following spoken message:

{text}

Your job:

1. Understand natural Hindi, Hinglish and common Indian shop vocabulary.
2. Extract EVERY separate transaction that the speaker clearly mentions.
3. Amounts are in Indian rupees (INR).
4. Money received from selling goods is income.
5. Money spent on stock, supplies, food, transport, bills or purchases is expense.
6. Do not invent an amount, transaction, date or category.
7. If the amount is unclear, use amount 0.
8. If the category is unclear, use kind "unknown".
9. If the speaker mentions two transactions, return two separate objects.
10. Keep each description short and faithful to what was said.
11. If the speaker asks for today's summary, set intent to "summary"
    and return an empty transactions list.
12. If the speaker corrects a previous entry, set intent to "correction".
    Do not claim that anything has been saved or changed.
13. If the message is not a transaction or summary request, set intent to "other".
14. Never say that a transaction has been saved. The application will ask
    the user for confirmation before saving.

Examples:

"Aaj 500 rupaye ka samaan becha"
=> one income transaction for 500.

"200 ka doodh kharida"
=> one expense transaction for 200.

"500 ka samaan becha aur 200 ka doodh kharida"
=> two transactions: income 500 and expense 200.

"Chai ke 15 rupaye diye"
=> one expense transaction for 15.

"500 nahi, 550 tha"
=> intent correction. Do not create a new transaction unless
the correction can be interpreted with the available conversation context.

Return only data matching the requested JSON schema.
"""

    try:
        client = genai.Client(api_key=API_KEY)

        response = client.models.generate_content(
            model=MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=AIResult,
            ),
        )

        if not response.text:
            raise ValueError("The AI returned an empty response.")

        result = AIResult.model_validate_json(response.text)

        # Server-side validation: reject invalid amounts.
        for tx in result.transactions:
            if tx.amount < 0:
                raise ValueError("Invalid negative transaction amount.")

        return result

    except Exception as exc:
        error_text = str(exc)

        if "429" in error_text or "RESOURCE_EXHAUSTED" in error_text:
            raise HTTPException(
                status_code=429,
                detail="Gemini free-tier limit reached. Please try later."
            )

        raise HTTPException(
            status_code=502,
            detail="AI could not understand this message. Please try again."
        )