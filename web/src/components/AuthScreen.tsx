import { useState } from "react";
import { post, setToken } from "../lib/api.ts";

interface Props {
  ownerExists: boolean;
  onAuthed: () => void;
}

export default function AuthScreen({ ownerExists, onAuthed }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = !ownerExists;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (creating && password !== confirmPassword) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await post<{ token: string }>(creating ? "/api/setup" : "/api/login", { username, password });
      setToken(res.token);
      onAuthed();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="mark">AE</div>
        <h1>AELI</h1>
        <p>
          {creating
            ? "Create the owner account for this AELI core. The account stays on this machine, and only you can sign in."
            : "Sign in to your AELI core."}
        </p>
        <div className="field">
          <label>Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
        </div>
        <div className="field">
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={creating ? "new-password" : "current-password"}
          />
          {creating && <span className="hint">At least 8 characters.</span>}
        </div>
        {creating && (
          <div className="field">
            <label>Repeat password</label>
            <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
          </div>
        )}
        <div className="auth-error">{error}</div>
        <button className="btn primary" type="submit" disabled={busy} style={{ justifyContent: "center", padding: "11px 14px" }}>
          {busy ? "Working…" : creating ? "Create account" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
