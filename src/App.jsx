
import { useMemo, useState } from "react";

const STORAGE_KEY = "dukaan-hisaab-transactions-v2";

// Local backend URL.
// For deployment, configure VITE_API_URL in Vercel.
const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

function readTransactions() {
  try {
    const value = JSON.parse(
      localStorage.getItem(STORAGE_KEY) || "[]"
    );
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function localDay() {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function money(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "hi-IN";
  utterance.rate = 0.94;

  window.speechSynthesis.speak(utterance);
}

export default function App() {
  const [transactions, setTransactions] = useState(readTransactions);

  const [message, setMessage] = useState(
    "Namaste! Aaj ka hisaab bolkar shuru karein."
  );

  const [transcript, setTranscript] = useState("");
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);

  const [pendingTransactions, setPendingTransactions] = useState([]);

  const [conversationContext, setConversationContext] = useState([]);

  const [error, setError] = useState("");

  const [manualDescription, setManualDescription] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualKind, setManualKind] = useState("income");

  const today = localDay();

  const todaysTransactions = useMemo(
    () =>
      transactions
        .filter(tx => tx.day === today)
        .sort((a, b) => b.id - a.id),
    [transactions, today]
  );

  const income = todaysTransactions
    .filter(tx => tx.kind === "income")
    .reduce((sum, tx) => sum + Number(tx.amount), 0);

  const expenses = todaysTransactions
    .filter(tx => tx.kind === "expense")
    .reduce((sum, tx) => sum + Number(tx.amount), 0);

  const balance = income - expenses;

  // Save data locally.
  function persist(next) {
    setTransactions(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  // Add one or more confirmed transactions.
  function saveTransactions(items) {
    if (!items.length) return;

    const invalid = items.some(item =>
      !item.description?.trim() ||
      !Number.isFinite(Number(item.amount)) ||
      Number(item.amount) <= 0 ||
      !["income", "expense"].includes(item.kind)
    );

    if (invalid) {
      setError(
        "Kuch details adhuri hain. Amount, description aur type check karein."
      );
      return;
    }

    const now = new Date();

    const newTransactions = items.map((item, index) => ({
      id: Date.now() + index,
      day: today,
      time: now.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit"
      }),
      description: item.description.trim(),
      amount: Number(item.amount),
      kind: item.kind
    }));

    persist([...newTransactions, ...transactions]);

    const reply =
      newTransactions.length === 1
        ? "Transaction darj kar diya."
        : `${newTransactions.length} transactions darj kar diye.`;

    setMessage(reply);
    speak(reply);

    setPendingTransactions([]);
    setTranscript("");
    setError("");
  }

  // Generate a summary from actual saved records.
  function saySummary() {
    const reply =
      `Aaj aapki kul kamai ${income} rupaye hai. ` +
      `Kul kharcha ${expenses} rupaye hai. ` +
      `Kamai mein se kharcha nikalne ke baad ${balance} rupaye bachte hain.`;

    setMessage(reply);
    speak(reply);
  }

  // Send speech text to the Gemini backend.
  async function processSpeech(text) {
    setTranscript(text);
    setError("");
    setPendingTransactions([]);
    setThinking(true);

    setMessage("Aapki baat samajh raha hoon...");

    try {
      const response = await fetch(
        `${API_BASE}/api/understand`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            text,
            context: conversationContext
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.detail || "AI service abhi available nahi hai."
        );
      }

      let reply = result.assistant_reply || "";

      // Summary: use real saved transaction totals.
      if (result.intent === "summary") {
        saySummary();

        setConversationContext(previous => [
          ...previous,
          { role: "user", content: text },
          { role: "assistant", content: "Daily summary provided." }
        ].slice(-8));

        return;
      }

      // Corrections must not silently change existing records.
      if (result.intent === "correction") {
        reply =
          reply ||
          "Aap kisi purani entry ko correct karna chahte hain. " +
          "Kripya sahi transaction aur amount dobara batayein. " +
          "Main bina confirmation ke purani entry nahi badlunga.";

        setMessage(reply);
        speak(reply);

        setConversationContext(previous => [
          ...previous,
          { role: "user", content: text },
          { role: "assistant", content: reply }
        ].slice(-8));

        return;
      }

      // Unrelated or unclear request.
      if (result.intent !== "transaction") {
        reply =
          result.clarification_question ||
          reply ||
          "Maaf kijiye, main samajh nahi paya. Kripya dobara boliye.";

        setMessage(reply);
        speak(reply);

        setConversationContext(previous => [
          ...previous,
          { role: "user", content: text },
          { role: "assistant", content: reply }
        ].slice(-8));

        return;
      }

      const detected = (result.transactions || []).map((item, index) => ({
        localId: `${Date.now()}-${index}`,
        description: item.description || "",
        amount: Number(item.amount),
        kind: item.kind || "unknown"
      }));

      if (detected.length === 0) {
        reply =
          result.clarification_question ||
          "Koi transaction samajh nahi aaya. Kripya dobara boliye.";

        setMessage(reply);
        speak(reply);
        return;
      }

      // Validate AI output before showing confirmation.
      const invalid = detected.some(item =>
        !Number.isFinite(item.amount) ||
        item.amount < 0 ||
        item.amount > 10000000
      );

      if (invalid) {
        throw new Error(
          "AI ne amount sahi tarah identify nahi kiya. Dobara boliye."
        );
      }

      setPendingTransactions(detected);

      const hasUnclear = detected.some(item =>
        item.amount <= 0 ||
        item.kind === "unknown" ||
        !["income", "expense", "unknown"].includes(item.kind)
      );

      reply = hasUnclear
        ? `Maine ${detected.length} transaction sune hain. Kripya details check karein.`
        : `Maine ${detected.length} transaction samjhe hain. Save karne se pehle confirm karein.`;

      setMessage(reply);
      speak(reply);

      setConversationContext(previous => [
        ...previous,
        { role: "user", content: text },
        {
          role: "assistant",
          content: JSON.stringify(detected)
        }
      ].slice(-8));

    } catch (err) {
      const reply =
        err.message ||
        "AI se connection nahi ho paya. Dobara try karein.";

      setError(reply);
      setMessage(reply);
      speak(reply);

    } finally {
      setThinking(false);
    }
  }

  // Update one pending transaction.
  function updatePending(localId, field, value) {
    setPendingTransactions(previous =>
      previous.map(item =>
        item.localId === localId
          ? { ...item, [field]: value }
          : item
      )
    );
  }

  // Start microphone.
  async function startListening() {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        "Voice input supported nahi hai. Chrome ya Edge use karein."
      );
      return;
    }

    if (!window.isSecureContext) {
      setError(
        "App ko localhost ya HTTPS par open karein."
      );
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone access available nahi hai.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });

      stream.getTracks().forEach(track => track.stop());

      const recognition = new SpeechRecognition();

      recognition.lang = "hi-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        setError("");
        setMessage("Sun raha hoon... ab boliye.");
      };

      recognition.onresult = event => {
        const spokenText = event.results?.[0]?.[0]?.transcript;

        if (spokenText) {
          processSpeech(spokenText);
        }
      };

      recognition.onerror = event => {
        const friendly =
          event.error === "not-allowed"
            ? "Microphone permission allow karein."
            : "Awaaz samajh nahi aayi. Dobara boliye.";

        setError(friendly);
        setMessage(friendly);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognition.start();

    } catch (err) {
      setListening(false);

      setError(
        err?.message ||
        "Microphone start nahi ho paya."
      );
    }
  }

  // Undo latest entry.
  function undoLast() {
    if (!todaysTransactions.length) return;

    const latest = todaysTransactions[0];

    persist(
      transactions.filter(tx => tx.id !== latest.id)
    );

    setMessage("Aakhri entry hata di hai.");
    speak("Aakhri entry hata di hai.");
  }

  // Delete one transaction.
  function deleteTransaction(id) {
    persist(transactions.filter(tx => tx.id !== id));
    setMessage("Transaction delete kar diya.");
  }

  // Export daily CSV.
  function exportCsv() {
    const rows = [
      ["Date", "Time", "Description", "Type", "Amount"],
      ...todaysTransactions.map(tx => [
        tx.day,
        tx.time,
        tx.description,
        tx.kind,
        tx.amount
      ])
    ];

    const csv = rows
      .map(row =>
        row
          .map(value =>
            `"${String(value).replace(/"/g, '""')}"`
          )
          .join(",")
      )
      .join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `dukaan-hisaab-${today}.csv`;
    link.click();

    URL.revokeObjectURL(url);
  }

  // Manual transaction.
  function submitManual(event) {
    event.preventDefault();

    if (!manualDescription.trim() || Number(manualAmount) <= 0) {
      return;
    }

    saveTransactions([
      {
        description: manualDescription,
        amount: Number(manualAmount),
        kind: manualKind
      }
    ]);

    setManualDescription("");
    setManualAmount("");
  }

  const canConfirm =
    pendingTransactions.length > 0 &&
    pendingTransactions.every(item =>
      item.description.trim() &&
      Number.isFinite(Number(item.amount)) &&
      Number(item.amount) > 0 &&
      ["income", "expense"].includes(item.kind)
    );

  return (
    <main className="page">

      <header className="header">
        <div className="logo">DH</div>

        <div>
          <h1>Dukaan Hisaab</h1>
          <p>Bolkar rakhein apne dukaan ka hisaab</p>
        </div>

        <span className="tag">AAJ KA HISAAB</span>
      </header>

      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}

      <section className="hero card">

        <p className="eyebrow">
          VOICE ASSISTANT · HINDI / HINGLISH
        </p>

        <h2>Aaj ka hisaab bolkar batayein</h2>

        <p className="message" aria-live="polite">
          {message}
        </p>

        <button
          className={`mic ${listening ? "active" : ""}`}
          onClick={startListening}
          disabled={listening || thinking}
        >
          <span className="mic-symbol">
            {listening ? "●" : "🎙"}
          </span>

          {listening
            ? "Sun raha hoon…"
            : thinking
              ? "Samajh raha hoon…"
              : "Bolne ke liye dabayein"}
        </button>

        <p className="hint">
          Kamai: “Aaj 500 rupaye ka samaan becha”
        </p>

        <p className="hint">
          Kharcha: “Aaj 200 rupaye ka samaan kharida”
        </p>

        <p className="hint">
          Multiple: “500 ka samaan becha aur 200 ka doodh kharida”
        </p>

        <p className="hint">
          Summary: “Aaj kitna kamaya?”
        </p>

        {transcript && (
          <div className="transcript">
            <b>Aapne kaha:</b> {transcript}
          </div>
        )}

        {pendingTransactions.length > 0 && (
          <div className="confirm">

            <b>Transaction confirm karein</b>

            <p>
              AI ne ye entries samjhi hain.
              Save karne se pehle details check karein.
            </p>

            {pendingTransactions.map((item, index) => (
              <div
                key={item.localId}
                style={{
                  border: "1px solid #ddd",
                  borderRadius: "10px",
                  padding: "12px",
                  marginTop: "12px"
                }}
              >

                <b>Transaction {index + 1}</b>

                <label>
                  Description

                  <input
                    value={item.description}
                    onChange={event =>
                      updatePending(
                        item.localId,
                        "description",
                        event.target.value
                      )
                    }
                    placeholder="Transaction description"
                  />
                </label>

                <label>
                  Amount (₹)

                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={item.amount > 0 ? item.amount : ""}
                    onChange={event =>
                      updatePending(
                        item.localId,
                        "amount",
                        event.target.value
                      )
                    }
                    placeholder="Amount"
                  />
                </label>

                <label>
                  Type

                  <select
                    value={item.kind}
                    onChange={event =>
                      updatePending(
                        item.localId,
                        "kind",
                        event.target.value
                      )
                    }
                  >
                    <option value="unknown">
                      Select type
                    </option>

                    <option value="income">
                      Kamai
                    </option>

                    <option value="expense">
                      Kharcha
                    </option>
                  </select>
                </label>

              </div>
            ))}

            <div className="actions">

              <button
                className="primary"
                onClick={() => saveTransactions(pendingTransactions)}
                disabled={!canConfirm}
              >
                Haan, sab save karein
              </button>

              <button
                onClick={() => setPendingTransactions([])}
              >
                Cancel
              </button>

            </div>

            {!canConfirm && (
              <p className="small-note">
                Save karne se pehle har entry ka amount,
                description aur type check karein.
              </p>
            )}

          </div>
        )}

      </section>

      <section className="summary">

        <div className="section-head">

          <div>
            <p className="eyebrow">AAJ KA SUMMARY</p>
            <h2>Aapka hisaab</h2>
          </div>

          <button className="outline" onClick={saySummary}>
            🔊 Sunayein
          </button>

        </div>

        <div className="stats">

          <div className="stat green">
            <span>Total kamai</span>
            <b>{money(income)}</b>
          </div>

          <div className="stat red">
            <span>Total kharcha</span>
            <b>{money(expenses)}</b>
          </div>

          <div className="stat dark">
            <span>Net balance</span>
            <b>{money(balance)}</b>
          </div>

        </div>

        <p className="small-note">
          Net balance = aaj darj ki gayi kamai minus
          aaj darj kiya gaya kharcha.
          Yeh zaroori nahi ki accounting profit ho.
        </p>

      </section>

      <section className="card ledger">

        <div className="section-head">

          <div>
            <p className="eyebrow">TRANSACTION HISTORY</p>
            <h2>Aaj ki entries</h2>
          </div>

          <span className="count">
            {todaysTransactions.length} entries
          </span>

        </div>

        {todaysTransactions.length === 0 ? (

          <p className="empty">
            Abhi koi entry nahi hai.
            Pehli entry bolkar add karein.
          </p>

        ) : (

          todaysTransactions.map(tx => (
            <div className="transaction" key={tx.id}>

              <div className={`tx-icon ${tx.kind}`}>
                {tx.kind === "income" ? "+" : "−"}
              </div>

              <div className="tx-copy">
                <b>{tx.description}</b>

                <span>
                  {tx.time} ·{" "}
                  {tx.kind === "income" ? "Kamai" : "Kharcha"}
                </span>
              </div>

              <strong className={tx.kind}>
                {tx.kind === "income" ? "+" : "−"}
                {money(tx.amount)}
              </strong>

              <button
                className="delete"
                title="Delete transaction"
                aria-label="Delete transaction"
                onClick={() => deleteTransaction(tx.id)}
              >
                ×
              </button>

            </div>
          ))

        )}

        <div className="ledger-actions">

          <button
            className="outline"
            onClick={undoLast}
            disabled={!todaysTransactions.length}
          >
            Aakhri entry undo
          </button>

          <button
            className="outline"
            onClick={exportCsv}
            disabled={!todaysTransactions.length}
          >
            CSV export
          </button>

        </div>

      </section>

      <details className="card manual">

        <summary>
          Voice kaam na kare? Manual entry karein
        </summary>

        <form onSubmit={submitManual}>

          <label>
            Description

            <input
              value={manualDescription}
              onChange={event =>
                setManualDescription(event.target.value)
              }
              placeholder="Jaise: Doodh kharida"
              required
            />
          </label>

          <label>
            Amount (₹)

            <input
              type="number"
              min="0.01"
              step="0.01"
              value={manualAmount}
              onChange={event =>
                setManualAmount(event.target.value)
              }
              placeholder="200"
              required
            />
          </label>

          <label>
            Type

            <select
              value={manualKind}
              onChange={event =>
                setManualKind(event.target.value)
              }
            >
              <option value="income">Kamai</option>
              <option value="expense">Kharcha</option>
            </select>
          </label>

          <button className="primary" type="submit">
            Entry save karein
          </button>

        </form>

      </details>

      <p className="footer">
        Dukaan Hisaab · Daily hisaab, sirf bolkar
      </p>

    </main>
  );
}
