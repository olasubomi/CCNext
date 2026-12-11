import Head from "next/head";
import Link from "next/link";
import { useState } from "react";
import { useSelector } from "react-redux";
import EmailVerification from "../EmailVerification";

export default function VerifyEmail() {
  const { authUser, isAuthenticated } = useSelector(state => state.Auth);
  const signedIn = Boolean(isAuthenticated && authUser?.email);
  const [emailInput, setEmailInput] = useState("");
  const [enteredEmail, setEnteredEmail] = useState("");
  const [completed, setCompleted] = useState(false);
  const email = signedIn ? authUser.email : enteredEmail;
  const verified = Boolean(signedIn && authUser.email_verified === true);

  function selectEmail(event) {
    event.preventDefault();
    setEnteredEmail(emailInput.trim());
  }

  return (
    <>
      <Head><title>Verify your email · Chop Chow</title></Head>
      <main className="verification">
        <h1>Verify your email address</h1>
        {email
          ? (
            <EmailVerification
              key={email}
              email={email}
              signedIn={signedIn}
              verified={verified}
              allowExistingCode
              onVerified={() => setCompleted(true)}
              onCancel={!signedIn ? () => setEnteredEmail("") : undefined}
            />
          )
          : (
            <form className="options" onSubmit={selectEmail}>
              <label htmlFor="verification-email">Registered email address</label>
              <input
                id="verification-email"
                type="email"
                autoComplete="email"
                value={emailInput}
                required
                onChange={event => setEmailInput(event.target.value)}
              />
              <button className="verification-button" type="submit">Continue</button>
            </form>
          )}
        {completed || verified
          ? <Link href="/dashboard/userprofile#account-verification">Continue to profile</Link>
          : <p><Link href="/login">Log in</Link> · <Link href="/signup">Back to registration</Link></p>}
      </main>
    </>
  );
}
