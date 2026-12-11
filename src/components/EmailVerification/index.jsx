import { useId, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { sendEmailOTP, verifyEmailOTP } from "../../actions";
import styles from "./verification.module.css";

export default function EmailVerification({
  email,
  signedIn = false,
  initiallySent = false,
  allowExistingCode = false,
  verified = false,
  onVerified,
  onCancel,
}) {
  const codeId = useId();
  const dispatch = useDispatch();
  const lock = useRef(false);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(initiallySent);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const requestMessage = signedIn
    ? "Check your email for the six-digit code."
    : "If your email address can be verified, check your inbox for a six-digit code.";
  const [message, setMessage] = useState(initiallySent ? requestMessage : "");

  async function runRequest(kind, action, fallback) {
    if (lock.current) return null;
    lock.current = true;
    setPending(kind);
    setError("");
    setMessage("");
    try {
      const result = await dispatch(action);
      if (result?.success === true) return result;
      setError(result?.message || fallback);
    } catch {
      setError(fallback);
    } finally {
      lock.current = false;
      setPending("");
    }
    return null;
  }

  async function requestCode() {
    const result = await runRequest("send", sendEmailOTP({ email, signedIn }), "Unable to request a verification code. Try again.");
    if (result) {
      setSent(true);
      setCode("");
      setMessage(requestMessage);
    }
  }

  async function submitCode(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return;
    const result = await runRequest("verify", verifyEmailOTP({ email, otp: code, signedIn }), "Email verification could not be confirmed. Try again.");
    if (result) {
      setConfirmed(true);
      setCode("");
      onVerified?.();
    }
  }

  if (verified || confirmed) return <p role="status">Email address verified.</p>;

  return (
    <div className={styles.verification}>
      <p>Verify your registered email: <strong>{email}</strong></p>
      {(sent || allowExistingCode) && (
        <form onSubmit={submitCode}>
          <label htmlFor={codeId}>Verification code</label>
          <div className={styles.actions}>
            <input
              id={codeId}
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              onChange={event => setCode(event.target.value.replace(/\D/g, ""))}
            />
            <button type="submit" disabled={Boolean(pending) || code.length !== 6}>
              {pending === "verify" ? "Verifying…" : "Verify code"}
            </button>
          </div>
        </form>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={requestCode} disabled={!email || Boolean(pending)}>
          {pending === "send" ? "Requesting code…" : sent ? "Resend code" : "Request verification code"}
        </button>
        {onCancel && <button type="button" onClick={onCancel} disabled={Boolean(pending)}>Cancel</button>}
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
