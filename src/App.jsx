import { useMemo, useState } from "react";

const STORAGE_KEY = "dukaan-hisaab-transactions-v2";

// Read saved transactions
function readTransactions() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

// Today's date
function localDay() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// Format Indian currency
function money(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

// Speak a response in Hindi
function speak(text) {
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "hi-IN";
  utterance.rate = 0.94;

  window.speechSynthesis.speak(utterance);
}

// Check whether the user is asking for the daily summary
function isSummaryRequest(text) {
  const value = text.toLowerCase();

  const phrases = [
    "kitna kamaya",
    "kitni kamai",
    "aaj ka hisaab",
    "hisab batao",
    "hisaab batao",
    "total batao",
    "summary",
    "total income",
    "how much did i earn",
    "how much earned",
    "aaj kitna bacha",
    "kitna bacha",
    "कितना कमाया",
    "कितनी कमाई",
    "हिसाब बताओ"
  ];

  return phrases.some(phrase => value.includes(phrase));
}

// Detect income or expense from the spoken sentence
function parseTransaction(text) {
  const clean = text.toLowerCase().trim();

  // Find every amount in the sentence
  const amountRegex = /(?:₹|rs\.?\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)/gi;
  const matches = [...clean.matchAll(amountRegex)];

  if (matches.length === 0) {
    return { error: "amount" };
  }

  // Do not silently ignore additional amounts
  if (matches.length > 1) {
    return {
      error: "multiple",
      amounts: matches.map(match =>
        Number(match[1].replace(/,/g, ""))
      )
    };
  }

  const amount = Number(matches[0][1].replace(/,/g, ""));

  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: "amount" };
  }

  const incomeWords = [
    "becha",
    "bechi",
    "bika",
    "bikri",
    "sale",
    "sold",
    "income",
    "kamai",
    "mila",
    "mile",
    "received",
    "jama",
    "बेचा",
    "बेची",
    "बिका",
    "बिक्री",
    "कमाई",
    "मिले",
    "मिला",
    "जमा"
  ];

  const expenseWords = [
    "kharida",
    "khareeda",
    "khareedi",
    "kharcha",
    "kharch",
    "diya",
    "diye",
    "paid",
    "bought",
    "purchase",
    "expense",
    "spend",
    "spent",
    "piya",
    "khaya",
    "khayi",
    "खरीदा",
    "खरीदी",
    "खर्च",
    "दिया",
    "दिए",
    "भुगतान",
    "पिया",
    "खाया",
    "खाई"
  ];

  const hasIncome = incomeWords.some(word => clean.includes(word));
  const hasExpense = expenseWords.some(word => clean.includes(word));

  // Conflicting words: ask the user instead of guessing
  if (hasIncome && hasExpense) {
    return {
      error: "type",
      amount,
      description: text.trim()
    };
  }

  // No clear category: ask the user
  if (!hasIncome && !hasExpense) {
    return {
      error: "type",
      amount,
      description: text.trim()
    };
  }

  return {
    amount,
    kind: hasIncome ? "income" : "expense",
    description: text.trim()
  };
}

export default function App() {
  const [transactions, setTransactions] = useState(readTransactions);

  const [message, setMessage] = useState(
    "Namaste! Aaj ka hisaab bolkar shuru karein."
  );

  const [transcript, setTranscript] = useState("");
  const [listening, setListening] = useState(false);
  const [pending, setPending] = useState(null);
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

  // Save transactions in the browser
  function persist(next) {
    setTransactions(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  // Save only after confirmation
  function save(item) {
    if (!item || !item.amount || !item.kind || !item.description?.trim()) {
      setError("Entry adhuri hai. Kripya details check karein.");
      return;
    }

    const transaction = {
      ...item,
      id: Date.now(),
      day: today,
      time: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit"
      })
    };

    persist([transaction, ...transactions]);

    const reply =
      item.kind === "income"
        ? `${item.amount} rupaye ki kamai darj kar di.`
        : `${item.amount} rupaye ka kharcha darj kar diya.`;

    setMessage(reply);
    speak(reply);

    setPending(null);
    setTranscript("");
    setError("");
  }

  // Handle what the user said
  function processSpeech(text) {
    setTranscript(text);
    setError("");
    setPending(null);

    if (isSummaryRequest(text)) {
      const reply =
        `Aaj aapki kul kamai ${income} rupaye hai. ` +
        `Kul kharcha ${expenses} rupaye hai. ` +
        `Kamai mein se kharcha nikalne ke baad ${balance} rupaye bachte hain.`;

      setMessage(reply);
      speak(reply);
      return;
    }

    const result = parseTransaction(text);

    if (result.error === "amount") {
      const reply =
        "Rakam samajh nahi aayi. Kripya amount dobara boliye, jaise 200 rupaye.";

      setMessage(reply);
      speak(reply);
      return;
    }

    if (result.error === "multiple") {
      const reply =
        `Maine ek se zyada rakam suni: ${result.amounts.join(" aur ")} rupaye. ` +
        "Galti se entry na ho, isliye ek baar mein sirf ek transaction boliye.";

      setMessage(reply);
      speak(reply);
      return;
    }

    if (result.error === "type") {
      setPending({
        ...result,
        kind: null
      });

      const reply =
        `${result.amount} rupaye samjhe. ` +
        "Yeh kamai hai ya kharcha?";

      setMessage(reply);
      speak(reply);
      return;
    }

    // Show confirmation. Do not save automatically.
    setPending(result);

    const reply =
      `${result.amount} rupaye ` +
      `${result.kind === "income" ? "ki kamai" : "ka kharcha"} samjha. ` +
      "Kya ise darj kar doon?";

    setMessage(reply);
    speak(reply);
  }

  // Start voice recognition
  async function startListening() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        "Is browser mein voice input supported nahi hai. Chrome ya Edge use karein."
      );
      return;
    }

    if (!window.isSecureContext) {
      setError(
        "App ko localhost ya HTTPS par kholein. HTML file ko seedha open na karein."
      );
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("MIC_UNAVAILABLE");
      }

      // Ask for microphone permission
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
            ? "Microphone permission allow karein, phir dobara try karein."
            : "Awaaz samajh nahi aayi. Dobara boliye ya manual entry use karein.";

        setError(friendly);
        setMessage(friendly);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognition.start();
    } catch (err) {
      setListening(false);

      const friendly =
        err?.name === "NotAllowedError" || err?.name === "SecurityError"
          ? "Microphone permission nahi mili. Browser site settings mein Microphone Allow karein."
          : err?.message === "MIC_UNAVAILABLE"
            ? "Chrome ya Edge mein http://localhost:5173 kholein."
            : "Microphone start nahi ho paya. Browser aur system microphone settings check karein.";

      setError(friendly);
      setMessage(friendly);
    }
  }

  // Read the daily summary aloud
  function saySummary() {
    const reply =
      `Aaj aapki kul kamai ${income} rupaye hai. ` +
      `Kul kharcha ${expenses} rupaye hai. ` +
      `Kamai mein se kharcha nikalne ke baad ${balance} rupaye bachte hain.`;

    setMessage(reply);
    speak(reply);
  }

  // Undo latest transaction
  function undoLast() {
    if (!todaysTransactions.length) return;

    const latest = todaysTransactions[0];

    const next = transactions.filter(tx => tx.id !== latest.id);

    persist(next);

    const reply = "Aakhri entry hata di hai.";

    setMessage(reply);
    speak(reply);
  }

  // Delete one transaction
  function deleteTransaction(id) {
    persist(transactions.filter(tx => tx.id !== id));
    setMessage("Transaction delete kar diya.");
  }

  // Export today's entries as CSV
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
          .map(value => `"${String(value).replace(/"/g, '""')}"`)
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

  // Manual transaction entry
  function submitManual(event) {
    event.preventDefault();

    if (!manualDescription.trim() || Number(manualAmount) <= 0) {
      return;
    }

    save({
      description: manualDescription.trim(),
      amount: Number(manualAmount),
      kind: manualKind
    });

    setManualDescription("");
    setManualAmount("");
  }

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
        <p className="eyebrow">VOICE ASSISTANT · HINDI / HINGLISH</p>

        <h2>Aaj ka hisaab bolkar batayein</h2>

        <p className="message" aria-live="polite">
          {message}
        </p>

        <button
          className={`mic ${listening ? "active" : ""}`}
          onClick={startListening}
          disabled={listening}
        >
          <span className="mic-symbol">
            {listening ? "●" : "🎙"}
          </span>

          {listening ? "Sun raha hoon…" : "Bolne ke liye dabayein"}
        </button>

        <p className="hint">
          Kamai: “Aaj 500 rupaye ka samaan becha”
        </p>

        <p className="hint">
          Kharcha: “Aaj 200 rupaye ka samaan kharida”
        </p>

        <p className="hint">
          Summary: “Aaj kitna kamaya?”
        </p>

        {transcript && (
          <div className="transcript">
            <b>Aapne kaha:</b> {transcript}
          </div>
        )}

        {/* Confirmation section */}
        {pending && (
          <div className="confirm">
            <b>Transaction confirm karein</b>

            <p>Speech recognition ne yeh suna:</p>

            <input
              value={pending.description}
              onChange={event =>
                setPending({
                  ...pending,
                  description: event.target.value
                })
              }
              aria-label="Transaction description"
            />

            {pending.kind === null ? (
              <>
                <p>Yeh kis tarah ki entry hai?</p>

                <div className="actions">
                  <button
                    onClick={() =>
                      setPending({
                        ...pending,
                        kind: "income"
                      })
                    }
                  >
                    Kamai
                  </button>

                  <button
                    onClick={() =>
                      setPending({
                        ...pending,
                        kind: "expense"
                      })
                    }
                  >
                    Kharcha
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Type:{" "}
                  <b>
                    {pending.kind === "income" ? "Kamai" : "Kharcha"}
                  </b>
                </p>

                <p>
                  Amount: <b>{money(pending.amount)}</b>
                </p>

                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => save(pending)}
                  >
                    Haan, save karein
                  </button>

                  <button onClick={() => setPending(null)}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* Daily summary */}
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
          Net balance = aaj darj ki gayi kamai − aaj darj kiya gaya kharcha.
          Yeh zaroori nahi ki accounting profit ho.
        </p>
      </section>

      {/* Transaction history */}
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
            Abhi koi entry nahi hai. Pehli entry bolkar add karein.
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

      {/* Manual entry */}
      <details className="card manual">
        <summary>Voice kaam na kare? Manual entry karein</summary>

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
              onChange={event => setManualKind(event.target.value)}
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