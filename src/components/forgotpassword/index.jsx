import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useDispatch } from "react-redux";
import imgLogo from "../../../public/assets/logos/CC_Logo_no_bg.png";
import { forgotPassword } from "../../actions";
import ForgotPasswordVerifier from "../forgotpasswordverifier";
import styles from "../Login/style.module.css";

export default function ForgotPassword() {
  const dispatch = useDispatch();
  const lock = useRef(false);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [open, setOpen] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (lock.current || !email.trim()) return;
    lock.current = true;
    setSending(true);
    setOpen(false);
    setResult(null);
    try {
      const response = await dispatch(forgotPassword(email.trim()));
      setResult(response);
      setOpen(response?.ok === true);
    } catch {
      setResult({ ok: false, message: "Unable to request a password reset. Try again later." });
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  return (
    <div className={styles.forgot_password}>
      <div className={styles.login_top}>
        <Link href="/">
          <Image src={imgLogo} alt="Chop Chow home" className={styles.login_main_logo_img} />
        </Link>
        <Link href="/login">Back to login</Link>
      </div>
      <h2>Forgot Password</h2>
      <h3>Enter your email address to request password reset instructions.</h3>
      <form onSubmit={submit}>
        <div className={styles.login_form}>
          <div className={styles.login_form_group}>
            <label htmlFor="reset-email" className={styles.login_form_label}>Email</label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              value={email}
              placeholder="Your email"
              required
              onChange={event => {
                setEmail(event.target.value);
                setResult(null);
              }}
              className={styles.login_form_input}
            />
          </div>
        </div>
        {result?.ok === false && <p className="msg-err" role="alert">{result.message}</p>}
        {result?.ok === true && !open && <p className="msg-success" role="status">{result.message}</p>}
        <button type="submit" disabled={sending || !email.trim()} className={styles.login_button}>
          {sending ? "Sending…" : "Send reset link"}
        </button>
      </form>
      <h3 className={styles.login_new}>I remember my password</h3>
      <Link href="/login" className={styles.login_button1}>Log In</Link>
      {open && <ForgotPasswordVerifier message={result.message} open={open} setOpen={setOpen} />}
    </div>
  );
}
